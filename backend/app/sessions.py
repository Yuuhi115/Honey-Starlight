import hashlib
import math
import secrets
import time
from collections import deque
from dataclasses import dataclass
from threading import Lock


EMAIL_TTL = 600
EMAIL_COOLDOWN = 60
EMAIL_MAX_ERRORS = 5


def email_digest(purpose: str, email: str, code: str) -> str:
    return hashlib.sha256(f"{purpose}:{email}:{code}".encode()).hexdigest()


def email_key(purpose: str, email: str) -> str:
    return f"honey:email:{purpose}:{email}"


@dataclass
class EmailCode:
    generation: str
    digest: str
    expires: float
    errors: int = 0


class RedisSessions:
    def __init__(self, url):
        from redis import Redis, WatchError

        self.client = Redis.from_url(url, socket_connect_timeout=5, socket_timeout=5)
        self.watch_error = WatchError

    def record_attempt(self, key, now, window, limit, attempt):
        with self.client.pipeline() as pipe:
            pipe.zremrangebyscore(key, "-inf", now - window)
            pipe.zadd(key, {attempt: now})
            pipe.zcard(key)
            pipe.zremrangebyrank(key, 0, -(limit + 1))
            pipe.expire(key, window)
            _, _, count, _, _ = pipe.execute()
        return count <= limit

    def store_refresh(self, key, now, lifetime, digest, previous):
        with self.client.pipeline() as pipe:
            for _ in range(8):
                try:
                    if previous is not None:
                        pipe.watch(key)
                        expiration = pipe.zscore(key, previous)
                        if expiration is None or expiration <= now:
                            return False
                        pipe.multi()
                        pipe.zrem(key, previous)
                    pipe.zremrangebyscore(key, "-inf", now)
                    pipe.zadd(key, {digest: now + lifetime})
                    pipe.expire(key, lifetime)
                    pipe.execute()
                    return True
                except self.watch_error:
                    continue
        return False

    def revoke(self, key, digest):
        if digest is None:
            self.client.delete(key)
        else:
            self.client.zrem(key, digest)

    def email_cooldown(self, key):
        return max(0, math.ceil(self.client.pttl(key + ":cooldown") / 1000))

    def store_email_code(self, key, generation, digest):
        # Check again atomically after rate limits and business validation.
        return self.client.eval("""
            local ttl = redis.call('PTTL', KEYS[2])
            if ttl >= 0 then return math.max(1, math.ceil(ttl / 1000)) end
            redis.call('SET', KEYS[2], ARGV[1], 'EX', ARGV[3])
            redis.call('HSET', KEYS[1], 'id', ARGV[1], 'digest', ARGV[2], 'errors', 0)
            redis.call('EXPIRE', KEYS[1], ARGV[4])
            return 0
        """, 2, key, key + ":cooldown", generation, digest, EMAIL_COOLDOWN, EMAIL_TTL)

    def check_email_code(self, key, digest):
        generation = self.client.eval("""
            local saved = redis.call('HGET', KEYS[1], 'digest')
            if not saved then return false end
            if saved == ARGV[1] then return redis.call('HGET', KEYS[1], 'id') end
            if redis.call('HINCRBY', KEYS[1], 'errors', 1) >= tonumber(ARGV[2]) then
                redis.call('DEL', KEYS[1])
            end
            return false
        """, 1, key, digest, EMAIL_MAX_ERRORS)
        return generation.decode() if generation else None

    def consume_email_code(self, key, generation):
        return bool(self.client.eval("""
            if redis.call('HGET', KEYS[1], 'id') ~= ARGV[1] then return 0 end
            return redis.call('DEL', KEYS[1])
        """, 1, key, generation))

    def rollback_email_code(self, key, generation):
        # A slow SMTP failure must never delete a later resend, even if digits repeat.
        self.client.eval("""
            if redis.call('HGET', KEYS[1], 'id') == ARGV[1] then redis.call('DEL', KEYS[1]) end
            if redis.call('GET', KEYS[2]) == ARGV[1] then redis.call('DEL', KEYS[2]) end
        """, 2, key, key + ":cooldown", generation)

    def close(self):
        self.client.close()


class MemorySessions:
    """Process-local sessions and rate limiting for single-process development and tests."""

    def __init__(self):
        self.lock = Lock()
        self.attempts = {}
        self.sessions = {}
        self.codes: dict[str, EmailCode] = {}
        self.cooldowns: dict[str, tuple[str, float]] = {}

    def record_attempt(self, key, now, window, limit, _attempt):
        with self.lock:
            # Each scope has its own window. A short login window must not clear daily limits.
            for name, (times, duration) in list(self.attempts.items()):
                if times[-1] <= now - duration:
                    del self.attempts[name]
            times, _ = self.attempts.setdefault(key, (deque(maxlen=limit), window))
            while times and times[0] <= now - window:
                times.popleft()
            allowed = len(times) < limit
            times.append(now)
            return allowed

    def store_refresh(self, key, now, lifetime, digest, previous):
        with self.lock:
            for name in list(self.sessions):
                active = self.sessions[name]
                for item in [item for item, expiration in active.items() if expiration <= now]:
                    del active[item]
                if not active:
                    del self.sessions[name]
            active = self.sessions.get(key, {})
            if previous is not None:
                if previous not in active:
                    return False
                del active[previous]
            active[digest] = now + lifetime
            self.sessions[key] = active
            return True

    def revoke(self, key, digest):
        with self.lock:
            if digest is None:
                self.sessions.pop(key, None)
            elif key in self.sessions:
                self.sessions[key].pop(digest, None)

    def _cooldown(self, key, now):
        entry = self.cooldowns.get(key)
        return max(0, math.ceil(entry[1] - now)) if entry else 0

    def email_cooldown(self, key):
        with self.lock:
            return self._cooldown(key, time.monotonic())

    def store_email_code(self, key, generation, digest):
        with self.lock:
            now = time.monotonic()
            if remaining := self._cooldown(key, now):
                return remaining
            for name, record in list(self.codes.items()):
                if record.expires <= now:
                    del self.codes[name]
            for name, (_, until) in list(self.cooldowns.items()):
                if until <= now:
                    del self.cooldowns[name]
            self.codes[key] = EmailCode(generation, digest, now + EMAIL_TTL)
            self.cooldowns[key] = (generation, now + EMAIL_COOLDOWN)
            return 0

    def check_email_code(self, key, digest):
        with self.lock:
            record = self.codes.get(key)
            if record is None:
                return None
            if record.expires <= time.monotonic():
                del self.codes[key]
                return None
            if secrets.compare_digest(record.digest, digest):
                return record.generation
            record.errors += 1
            if record.errors >= EMAIL_MAX_ERRORS:
                del self.codes[key]
            return None

    def consume_email_code(self, key, generation):
        with self.lock:
            record = self.codes.get(key)
            if not record or record.generation != generation:
                return False
            del self.codes[key]
            return record.expires > time.monotonic()

    def rollback_email_code(self, key, generation):
        with self.lock:
            if key in self.codes and self.codes[key].generation == generation:
                del self.codes[key]
            if key in self.cooldowns and self.cooldowns[key][0] == generation:
                del self.cooldowns[key]

    def close(self):
        self.codes.clear()
        self.cooldowns.clear()
        self.attempts.clear()
        self.sessions.clear()
