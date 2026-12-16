from collections import deque
from threading import Lock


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

    def close(self):
        self.client.close()


class MemorySessions:
    """Process-local sessions and rate limiting for single-process development and tests."""

    def __init__(self):
        self.lock = Lock()
        self.attempts = {}
        self.sessions = {}

    def record_attempt(self, key, now, window, limit, _attempt):
        with self.lock:
            for expired in [name for name, times in self.attempts.items() if times[-1] <= now - window]:
                del self.attempts[expired]
            times = self.attempts.setdefault(key, deque(maxlen=limit))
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

    def close(self):
        self.attempts.clear()
        self.sessions.clear()
