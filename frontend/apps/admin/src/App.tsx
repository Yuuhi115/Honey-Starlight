import React, { useState } from "react";
import {
  Award,
  Disc3,
  FileText,
  KeyRound,
  LayoutDashboard,
  LogOut,
  Mail,
  MessageSquare,
  Music2,
  Palette,
  ShieldCheck,
  Youtube,
} from "lucide-react";
import { AdminLoginScreen } from "./components/AdminLoginScreen";
import { AlbumsPage } from "./pages/AlbumsPage";
import { CommentsModerationPage } from "./pages/CommentsModerationPage";
import { CrawlerPage } from "./pages/CrawlerPage";
import { DashboardPage } from "./pages/DashboardPage";
import { InvitesUsersPage } from "./pages/InvitesUsersPage";
import { LyricsPage } from "./pages/LyricsPage";
import { MailSettingsPage } from "./pages/MailSettingsPage";
import { RankingsOverviewPage } from "./pages/RankingsOverviewPage";
import { ThemeConfigPage } from "./pages/ThemeConfigPage";
import { TracksPage } from "./pages/TracksPage";
import { AdminAuthProvider, useAdminAuth } from "./state/AdminAuthContext";
import { ToastProvider } from "./state/ToastContext";

type AdminTab =
  | "dashboard"
  | "tracks"
  | "crawler"
  | "lyrics"
  | "albums"
  | "comments"
  | "rankings"
  | "theme"
  | "mail"
  | "invites";

const NAV_ITEMS: { id: AdminTab; label: string; icon: React.ReactNode }[] = [
  { id: "dashboard", label: "系统总览", icon: <LayoutDashboard size={16} /> },
  { id: "tracks", label: "曲库管理", icon: <Music2 size={16} /> },
  { id: "crawler", label: "本地采集与切片", icon: <Youtube size={16} /> },
  { id: "lyrics", label: "歌词工作室", icon: <FileText size={16} /> },
  { id: "albums", label: "专辑管理", icon: <Disc3 size={16} /> },
  { id: "comments", label: "评论与举报", icon: <MessageSquare size={16} /> },
  { id: "rankings", label: "全站评分洞察", icon: <Award size={16} /> },
  { id: "theme", label: "客户端外观", icon: <Palette size={16} /> },
  { id: "mail", label: "邮件服务", icon: <Mail size={16} /> },
  { id: "invites", label: "邀请码与用户", icon: <KeyRound size={16} /> },
];

const AdminWorkspace: React.FC = () => {
  const { user, serverUrl, logout } = useAdminAuth();
  const [tab, setTab] = useState<AdminTab>("dashboard");

  return (
    <div className="hs-ambient-canvas flex h-full w-full overflow-hidden">
      <aside className="hs-glass flex w-56 shrink-0 flex-col justify-between border-y-0 border-l-0 p-4">
        <div>
          <div className="mb-6 flex items-center gap-2.5 px-1">
            <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-[var(--accent-honey-soft)] text-[var(--accent-honey)]">
              <ShieldCheck size={17} />
            </span>
            <div>
              <p className="text-xs font-bold text-[var(--text-primary)]">Honey &amp; Starlight</p>
              <p className="text-[10px] text-[var(--accent-honey)]">Studio Admin</p>
            </div>
          </div>

          <nav className="space-y-1">
            {NAV_ITEMS.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-xs font-medium transition ${
                  tab === item.id
                    ? "bg-[var(--accent-honey-soft)] text-[var(--accent-honey)]"
                    : "text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]"
                }`}
              >
                {item.icon}
                {item.label}
              </button>
            ))}
          </nav>
        </div>

        <div className="space-y-2 border-t border-[var(--border-subtle)] pt-3 text-xs">
          <div className="rounded-xl bg-[var(--bg-elevated)]/70 p-2.5">
            <p className="truncate font-medium text-[var(--text-primary)]">{user?.nickname}</p>
            <p className="truncate text-[10px] text-[var(--text-secondary)]">{serverUrl}</p>
          </div>
          <button
            type="button"
            onClick={() => void logout()}
            className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-[var(--status-danger)]/40 py-2 text-[var(--status-danger)] hover:bg-[var(--status-danger)]/10"
          >
            <LogOut size={13} /> 退出登录
          </button>
        </div>
      </aside>

      <main className="min-w-0 flex-1 overflow-y-auto px-7 py-6">
        {tab === "dashboard" && <DashboardPage />}
        {tab === "tracks" && <TracksPage />}
        {tab === "crawler" && <CrawlerPage />}
        {tab === "lyrics" && <LyricsPage />}
        {tab === "albums" && <AlbumsPage />}
        {tab === "comments" && <CommentsModerationPage />}
        {tab === "rankings" && <RankingsOverviewPage />}
        {tab === "theme" && <ThemeConfigPage />}
        {tab === "mail" && <MailSettingsPage />}
        {tab === "invites" && <InvitesUsersPage />}
      </main>
    </div>
  );
};

const RootGate: React.FC = () => {
  const { isAuthenticated } = useAdminAuth();
  return isAuthenticated ? <AdminWorkspace /> : <AdminLoginScreen />;
};

export const App: React.FC = () => (
  <ToastProvider>
    <AdminAuthProvider>
      <RootGate />
    </AdminAuthProvider>
  </ToastProvider>
);
