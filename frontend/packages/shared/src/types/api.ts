export type UserRole = "user" | "admin";
export type UserStatus = "active" | "banned";
export type ReleaseType = "album" | "ep" | "single" | "cover" | "live" | "stream_cut";
export type TrackCategory = "original" | "cover" | "live" | "collab";
export type VocalType = "solo" | "duet" | "chorus";
export type TrackStatus = "draft" | "published";
export type AliasLang = "ja" | "romaji" | "zh";
export type ThemeMode = "dark" | "light" | "system";
export type MotionLevel = "minimal" | "standard" | "rich";
export type CachePolicy = "auto" | "manual" | "off";

export interface ApiErrorBody {
  error: {
    code: string;
    message: string;
    details?: unknown;
  };
}

export interface PaginatedResponse<T> {
  items: T[];
  total: number;
  page: number;
  page_size: number;
}

export interface HealthResponse {
  status: string;
  app: string;
  version: string;
  server_time: string;
}

export interface UserProfile {
  id: string;
  email: string;
  nickname: string;
  role: UserRole;
  status: UserStatus;
  created_at: string;
}

export interface AuthResponse {
  user: UserProfile;
  access_token: string;
  refresh_token: string;
  media_ticket: string;
}

export interface RefreshResponse {
  access_token: string;
  refresh_token: string;
  media_ticket: string;
}

export interface TrackAlias {
  id: string;
  alias: string;
  lang: AliasLang;
}

export interface TrackSummary {
  id: string;
  source?: "cloud" | "local";
  local_audio_path?: string | null;
  local_cover_path?: string | null;
  title: string;
  artist: string;
  album_id: string | null;
  album_title: string | null;
  release_date: string | null;
  release_type: ReleaseType;
  category: TrackCategory;
  vocal: VocalType;
  original_artist: string | null;
  duration_sec: number;
  disc_no: number;
  track_no: number;
  audio_mime: string | null;
  audio_size_bytes: number;
  audio_sha256: string | null;
  cover_thumb_url: string | null;
  cover_full_url: string | null;
  lyrics_supported: boolean;
  has_lyrics: boolean;
  is_favorited: boolean;
  community_avg_score: number | null;
  community_rating_count: number;
  status: TrackStatus;
  source_url: string | null;
  notes: string | null;
  aliases: TrackAlias[];
  created_at: string;
  comment_count?: number;
}

export interface PlayTicketResponse {
  stream_url: string;
  expires_at: string;
  audio_sha256: string | null;
  audio_size_bytes: number;
}

export interface AlbumSummary {
  id: string;
  title: string;
  release_date: string | null;
  release_type: ReleaseType;
  description: string | null;
  cover_thumb_url: string | null;
  cover_full_url: string | null;
  track_count: number;
  created_at?: string;
}

export interface AlbumDetailResponse {
  album: AlbumSummary;
  tracks: TrackSummary[];
  comment_count: number;
}

export interface OriginalArtistItem {
  name: string;
  track_count: number;
}

export interface SearchResponse {
  tracks: TrackSummary[];
  albums: AlbumSummary[];
  original_artists: OriginalArtistItem[];
}

export interface PlaylistSummary {
  id: string;
  name: string;
  description: string | null;
  track_count?: number;
  created_at: string;
  updated_at?: string;
}

export interface PlaylistDetail extends PlaylistSummary {
  tracks: TrackSummary[];
}

export interface InviteCodeItem {
  id: string;
  code: string;
  max_uses: number;
  used_count: number;
  expires_at: string | null;
  is_active: boolean;
  note: string | null;
  created_at: string;
}

export interface SystemStatsResponse {
  track_count: number;
  published_track_count: number;
  draft_track_count: number;
  album_count: number;
  user_count: number;
  audio_bytes: number;
  image_bytes: number;
  comment_count?: number;
  pending_report_count?: number;
  rated_track_count?: number;
  total_rating_entries?: number;
  active_rater_count?: number;
}

export type LyricsSource = "lrclib" | "youtube_sub" | "netease" | "manual" | "ai_byok";
export type LyricsProvider = "all" | "netease" | "lrclib";

export interface LyricLine {
  time_ms: number;
  text: string;
  translation?: string | null;
  romaji?: string | null;
}

export interface TrackLyricsResponse {
  track_id: string;
  lyrics_supported: boolean;
  has_lyrics: boolean;
  offset_ms: number;
  has_translation: boolean;
  has_romaji: boolean;
  source: LyricsSource | null;
  lines: LyricLine[];
  updated_at?: string | null;
}

export interface LyricsSearchCandidate {
  provider: "netease" | "lrclib";
  title: string;
  artist: string;
  duration_sec: number | null;
  synced: boolean;
  has_translation: boolean;
  has_romaji: boolean;
  lines: LyricLine[];
}

export type HeroOverlayColor = "dark" | "cream";

export interface ClientThemeConfig {
  app_name: string;
  hero_title: string;
  hero_subtitle: string;
  hero_image_url: string | null;
  hero_overlay_color: HeroOverlayColor;
  hero_overlay_opacity: number;
  backdrop_image_dark_url: string | null;
  backdrop_image_light_url: string | null;
  backdrop_blur_px: number;
  backdrop_opacity: number;
  accent_honey_dark: string;
  accent_honey_light: string;
  client_server_url: string | null;
  updated_at: string | null;
}

export interface ClientBootstrapConfig {
  client_server_url: string | null;
  email_verification_enabled?: boolean;
  updated_at: string | null;
}

export type EmailCodePurpose = "register" | "login" | "reset_password";

export interface EmailCodeSendResponse {
  sent: boolean;
  expires_in_sec: number;
  cooldown_sec: number;
}

export type SmtpSecurityMode = "ssl" | "starttls" | "none";

export interface SmtpConfigResponse {
  enabled: boolean;
  host: string;
  port: number;
  security: SmtpSecurityMode;
  username: string | null;
  has_password: boolean;
  from_name: string;
  from_email: string | null;
  is_ready: boolean;
  updated_at: string | null;
}

export interface SmtpConfigUpdatePayload {
  enabled?: boolean;
  host?: string;
  port?: number;
  security?: SmtpSecurityMode;
  username?: string | null;
  password?: string | null;
  clear_password?: boolean;
  from_name?: string;
  from_email?: string | null;
}

export interface SmtpTestResponse {
  ok: boolean;
  message: string;
}

export type AssetUploadKind =
  | "backdrop_dark"
  | "backdrop_light"
  | "backdrop"
  | "hero"
  | "album_cover"
  | "track_cover";

export interface AssetUploadResponse {
  asset_url: string;
  thumb_url: string | null;
  full_url: string | null;
}

export type CommentTargetType = "track" | "album";
export type CommentSort = "latest" | "hot";
export type ReportStatus = "pending" | "resolved" | "dismissed";

export interface CommentAuthor {
  id: string;
  nickname: string;
  role: UserRole;
}

export interface CommentItem {
  id: string;
  target_type: CommentTargetType;
  target_id: string;
  parent_id: string | null;
  reply_to_nickname: string | null;
  user: CommentAuthor;
  content: string;
  like_count: number;
  liked_by_me: boolean;
  reply_count: number;
  replies: CommentItem[];
  created_at: string;
}

export interface AdminCommentItem extends CommentItem {
  target_title: string;
}

export interface CommentLikeResponse {
  like_count: number;
  liked_by_me: boolean;
}

export interface ReportedCommentSummary {
  id: string;
  target_type: CommentTargetType;
  target_id: string;
  target_title: string;
  parent_id: string | null;
  content: string;
  user: CommentAuthor;
  created_at: string;
}

export interface CommentReportItem {
  id: string;
  comment_id: string | null;
  reason: string;
  status: ReportStatus;
  reporter: CommentAuthor;
  comment: ReportedCommentSummary | null;
  created_at: string;
  resolved_at: string | null;
  resolved_by: string | null;
}

export interface TierDefinition {
  tier_index: number;
  label: string;
  color: string;
  raw_score: number;
}

export interface TierEntry {
  track_id: string;
  tier_index: number;
  position: number;
  raw_score: number;
  normalized_score: number;
  updated_at: string;
}

export interface UserTierBoard {
  tier_count: number;
  tiers: TierDefinition[];
  entries: TierEntry[];
  updated_at: string | null;
}

export type RankingSort = "score_desc" | "score_asc" | "count_desc";

export interface TrackRankingItem {
  rank: number;
  track: TrackSummary;
  avg_score: number | null;
  rating_count: number;
  my_tier_label: string | null;
  my_raw_score: number | null;
  my_tier_count: number | null;
  my_normalized_score: number | null;
}
