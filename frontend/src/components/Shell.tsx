import { useScrollHeader } from "../hooks/useScrollHeader";
import "../styles/chrome-actions.css";
import "../styles/focus-streak.css";
import DayLoopMark from "./DayLoopMark";
import { Capacitor, SystemBars, SystemBarsStyle } from "@capacitor/core";
import { lazy, Suspense, useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode, type TouchEvent } from "react";
import { createPortal } from "react-dom";
import { NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import {
  BarChart3, Bell, CalendarDays, CheckSquare, ChevronsLeft, FolderKanban, Flame, LayoutDashboard, LogOut, Moon,
  NotebookPen, Plus, Repeat, Search, Sun, Wallet, ArrowUpRight, Command, UserCircle, PanelsTopLeft, Activity, Settings, CheckCheck, MessageSquare,
} from "lucide-react";
import { useDismissNotification, useMarkAllNotificationsRead, useNotificationCenter, useProfile, useSearch, useStreakOverview } from "../hooks/data";
import { toast } from "../lib/toast";
import { setTheme, useTheme } from "../hooks/useTheme";
import { Modal, Toaster } from "./ui";
import { habitToday } from "../lib/habitStatus";
import { calculateFocusStreak, loadFocusSelection, saveFocusSelection } from "../lib/focusStreak";
import { apiRequest } from "../lib/api";
import { useQueryClient } from "@tanstack/react-query";
import { isNativeMobile } from "../lib/mobileData";
import { alertPermission, deadlinePreferences, taskDeadlineAlerts, nativeAlerts, requestAlertPermission, scheduleUpcomingAlerts, showAlert, type AlertPermission } from "../lib/notifications";

import ReleaseInfo from "./ReleaseInfo";
import IdentityAvatar from "./IdentityAvatar";
import { savedAccounts, switchAccount } from "../lib/accounts";
import { clearAccountAlerts } from "../lib/notifications";
const StreakHistoryContent = lazy(() => import("./StreakHistoryContent"));

const NAV = [
  { to: "/", label: "Dashboard", icon: LayoutDashboard, end: true },
  { to: "/tasks", label: "Tasks", icon: CheckSquare },
  { to: "/projects", label: "Projects", icon: FolderKanban },
  { to: "/habits", label: "Habits", icon: Repeat },
  { to: "/trackers", label: "Trackers", icon: Activity },
  { to: "/finance", label: "Finance", icon: Wallet },
  { to: "/notes", label: "Notes", icon: NotebookPen },
  { to: "/calendar", label: "Calendar", icon: CalendarDays },
  { to: "/analytics", label: "Analytics", icon: BarChart3 },
] as const;

const mobileShortcuts = new Set<string>(["/", "/tasks", "/habits", "/finance"]);
export const SWIPE_ROUTES = ["/","/tasks","/habits","/finance","/projects","/notes","/calendar","/streaks","/analytics","/profile","/settings","/trackers"];

const safeGet = (k: string) => { try { return window.localStorage.getItem(k); } catch { return null; } };
const safeSet = (k: string, v: string) => { try { window.localStorage.setItem(k, v); } catch { /* storage unavailable */ } };

export function Logo({ light = true }: { light?: boolean }) {
  return (
    <span className="logo" style={light ? undefined : { color: "var(--ink)" }}>
      <DayLoopMark />
      <span className="lab">dayloop</span>
    </span>
  );
}

export default function Shell({ onSignOut, identity }: { onSignOut: () => void; identity: string }) {
  const queryClient = useQueryClient();
  const pullStart = useRef<number | null>(null);
  const swipeStart = useRef<{ x: number; y: number; pathname: string } | null>(null);
  const [pullDistance, setPullDistance] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  const [cachedReads, setCachedReads] = useState<Record<string, "pending" | "server" | "offline">>({});
  useEffect(() => {
    if (!isNativeMobile) return;
    const update = (event: Event) => {
      const { stale, path, reason } = (event as CustomEvent<{ stale: boolean; path: string; reason?: "pending" | "server" | "offline" }>).detail;
      if (!path) return;
      setCachedReads(previous => {
        const next = { ...previous };
        if (stale && reason) next[path] = reason;
        else delete next[path];
        return next;
      });
    };
    window.addEventListener("dayloop:cache-state", update);
    return () => window.removeEventListener("dayloop:cache-state", update);
  }, []);
  const refreshable = /^\/(?:$|habits(?:\/|$)|tasks(?:\/|$)|projects(?:\/|$)|finance(?:\/|$)|calendar(?:\/|$)|notes(?:\/|$)|streaks(?:\/|$)|analytics(?:\/|$))/.test(window.location.pathname);
  const startPull = (event: TouchEvent<HTMLElement>, dock = false) => {
    const touch = event.touches[0];
    swipeStart.current = null;
    const target = event.target instanceof Element ? event.target : null;
    const overlay = document.querySelector('[role="dialog"], .profile-menu, .notification-center');
    if (!overlay && touch && event.touches.length === 1 && window.matchMedia("(max-width: 900px)").matches
      && touch.clientX > 16 && touch.clientX < window.innerWidth - 16
      && (dock || !target?.closest("input,select,textarea,[contenteditable],[role=slider],[role=dialog],[data-no-swipe]"))) {
      let scrollsHorizontally = false;
      for (let element = target; element && element !== event.currentTarget; element = element.parentElement) {
        if (element.scrollWidth > element.clientWidth && /auto|scroll/.test(getComputedStyle(element).overflowX)) {
          scrollsHorizontally = true;
          break;
        }
      }
      if (dock || !scrollsHorizontally) swipeStart.current = { x: touch.clientX, y: touch.clientY, pathname: window.location.pathname };
    }
    pullStart.current = null;
    if (dock || overlay || !touch || event.touches.length !== 1 || target?.closest("input,select,textarea,[contenteditable],svg,[role=slider]") || !isNativeMobile || !refreshable || refreshing || window.scrollY > 0 || event.currentTarget.scrollTop > 0) return;
    pullStart.current = event.touches[0]?.clientY ?? null;
  };
  const movePull = (event: TouchEvent<HTMLElement>) => {
    if (pullStart.current === null) return;
    const touch = event.touches[0];
    const start = swipeStart.current;
    if (touch && start && Math.abs(touch.clientX - start.x) > Math.abs(touch.clientY - start.y)) {
      setPullDistance(0);
      return;
    }
    setPullDistance(Math.min(110, Math.max(0, (touch?.clientY ?? pullStart.current) - pullStart.current)));
  };
  const endPull = (event: TouchEvent<HTMLElement>) => {
    pullStart.current = null;
    const start = swipeStart.current;
    swipeStart.current = null;
    const end = event.changedTouches[0];
    if (start && end && start.pathname === window.location.pathname) {
      const dx = end.clientX - start.x;
      const dy = end.clientY - start.y;
      const shortcuts = SWIPE_ROUTES;
      const current = start.pathname.startsWith("/tasks/") ? "/tasks" : start.pathname.startsWith("/projects/") ? "/projects" : start.pathname;
      const index = shortcuts.indexOf(current);
      const destination = shortcuts[((index < 0 ? 0 : index) + (dx < 0 ? 1 : -1) + shortcuts.length) % shortcuts.length];
      if (index >= 0 && destination && Math.abs(dx) >= 72 && Math.abs(dx) > 1.6 * Math.abs(dy)) {
        setPullDistance(0);
        navigate(destination);
        return;
      }
    }
    if (pullDistance < 72 || refreshing) { setPullDistance(0); return; }
    setRefreshing(true);
    void queryClient.invalidateQueries({ refetchType: "active" }).finally(() => { setPullDistance(0); setRefreshing(false); });
  };
  const [collapsed, setCollapsed] = useState(() => safeGet("dl-rail") === "1");
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [browseOpen, setBrowseOpen] = useState(false);
  const [tourBrowse, setTourBrowse] = useState(false);
  useEffect(() => {
    const handleTourBrowse = (event: Event) => {
      const open = (event as CustomEvent<boolean>).detail === true;
      setTourBrowse(open);
      if (open) setBrowseOpen(false);
    };
    window.addEventListener("dayloop:tour-browse", handleTourBrowse);
    return () => window.removeEventListener("dayloop:tour-browse", handleTourBrowse);
  }, []);
  const theme = useTheme();
  const [entered, setEntered] = useState(true);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const notificationRef = useRef<HTMLDivElement>(null);
  const [permission, setPermission] = useState<AlertPermission>("default");
  const [deadlinePrefs, setDeadlinePrefs] = useState(deadlinePreferences);
  const [deadlineNow, setDeadlineNow] = useState(Date.now);
  useEffect(() => { const refresh = () => setDeadlinePrefs(deadlinePreferences()); const timer = window.setInterval(() => setDeadlineNow(Date.now()), 30000); window.addEventListener("dayloop:deadline-preferences", refresh); return () => {window.clearInterval(timer);window.removeEventListener("dayloop:deadline-preferences",refresh);}; }, []);
  const delivered = useRef(new Set<string>());
  const [streakOpen, setStreakOpen] = useState(false);
  const [focusOpen, setFocusOpen] = useState(false);
  const [focusIds, setFocusIds] = useState(() => loadFocusSelection(identity));
  const [focusDraft, setFocusDraft] = useState<string[]>([]);
  const openFocus = () => { setFocusDraft(focusIds); setFocusOpen(true); };
  const saveFocus = (ids: string[]) => {
    if (!saveFocusSelection(identity, ids)) { toast("Could not save streak habits on this device.", "error"); return; }
    setFocusIds(ids);
    setFocusOpen(false);
  };
  const [profileOpen, setProfileOpen] = useState(false);
  const [tourAccount, setTourAccount] = useState(false);
  useEffect(() => {
    const onTourAccount = (event: Event) => {
      const open = (event as CustomEvent<boolean>).detail === true;
      setTourAccount(open);
      if (open) { setProfileOpen(false); setBrowseOpen(false); }
    };
    window.addEventListener("dayloop:tour-account", onTourAccount);
    return () => window.removeEventListener("dayloop:tour-account", onTourAccount);
  }, []);
  const [feedbackOpen, setFeedbackOpen] = useState(false);
  const [feedbackText, setFeedbackText] = useState("");
  const [feedbackBusy, setFeedbackBusy] = useState(false);
  const profileMenuRef = useRef<HTMLDivElement>(null);
  const location = useLocation();
  const section = location.pathname.split("/")[1] || "";
  const relevant = Object.entries(cachedReads).filter(([path]) => {
    if (!section) return /^\/(tasks|habits|insights|finance|calendar|projects)(\/|\?|$)/.test(path);
    const scope = section === "streaks" ? "habits" : section === "analytics" ? "insights" : section;
    return path === "/" + scope || path.startsWith("/" + scope + "/") || path.startsWith("/" + scope + "?");
  }).map(([,reason]) => reason);
  const cacheMessage = relevant.includes("offline") ? "Offline · Showing saved data."
    : relevant.includes("server") ? "Can't reach DayLoop's server · Showing saved data."
    : relevant.includes("pending") ? "Changes pending sync · Showing local data." : null;
  const scrollHeader = useScrollHeader(location.pathname);
  const navigate = useNavigate();
  useEffect(() => {
    const closeOverlay = (event: Event) => {
      const open = feedbackOpen || streakOpen || focusOpen || paletteOpen || browseOpen || notificationsOpen || profileOpen;
      if (!open) return;
      event.preventDefault();
      setFeedbackOpen(false); setStreakOpen(false); setFocusOpen(false); setPaletteOpen(false);
      setBrowseOpen(false); setNotificationsOpen(false); setProfileOpen(false);
    };
    window.addEventListener("dayloop:back-overlay", closeOverlay);
    return () => window.removeEventListener("dayloop:back-overlay", closeOverlay);
  }, [feedbackOpen, streakOpen, focusOpen, paletteOpen, browseOpen, notificationsOpen, profileOpen]);
  const profile = useProfile();
  const notificationCenter = useNotificationCenter();
  const markAllRead = useMarkAllNotificationsRead();
  const dismissNotification = useDismissNotification();
  const streakOverview = useStreakOverview();

  useEffect(() => {
    if (theme === "system") document.documentElement.removeAttribute("data-theme");
    else document.documentElement.setAttribute("data-theme", theme);
    if (Capacitor.getPlatform() === "android") void SystemBars.setStyle({style:theme === "dark" ? SystemBarsStyle.Dark : theme === "light" ? SystemBarsStyle.Light : SystemBarsStyle.Default}).catch(()=>{});
  }, [theme]);
  useEffect(() => { safeSet("dl-rail", collapsed ? "1" : "0"); }, [collapsed]);
  useEffect(() => {
    setProfileOpen(false);
    setBrowseOpen(false);
    setNotificationsOpen(false);
  }, [location.pathname]);
  useEffect(() => {
    if (!profileOpen) return;
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node;
      const trigger = Array.from(document.querySelectorAll(".profile-trigger")).some((node) => node.contains(target));
      if (!profileMenuRef.current?.contains(target) && !trigger) setProfileOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => { if (event.key === "Escape") setProfileOpen(false); };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => { document.removeEventListener("pointerdown", onPointerDown); document.removeEventListener("keydown", onKeyDown); };
  }, [profileOpen]);

  useEffect(() => {
    if (!notificationsOpen) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!notificationRef.current?.contains(event.target as Node)) setNotificationsOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => { if (event.key === "Escape") setNotificationsOpen(false); };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => { document.removeEventListener("pointerdown", onPointerDown); document.removeEventListener("keydown", onKeyDown); };
  }, [notificationsOpen]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.isComposing || document.querySelector('[aria-modal="true"]')) return;
      const target = e.target as HTMLElement;
      const typing = target.isContentEditable || /INPUT|TEXTAREA|SELECT/.test(target.tagName);
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") { e.preventDefault(); setPaletteOpen((o) => !o); }
      else if (e.key === "/" && !typing) { e.preventDefault(); setPaletteOpen(true); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    void alertPermission().then(setPermission);
    const refresh = () => { void alertPermission().then(setPermission); };
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => { window.removeEventListener("focus", refresh); document.removeEventListener("visibilitychange", refresh); };
  }, []);


  useEffect(() => {
    const storageKey = `dayloop:notified:${identity}`;
    const alertOwner = identity.startsWith("firebase:") ? identity.slice(9) : null;
    try {
      const previous: unknown = JSON.parse(safeGet(storageKey) ?? "[]");
      if (Array.isArray(previous)) previous.forEach((key) => {
        if (typeof key === "string") delivered.current.add(key);
      });
    } catch { /* Start with the reminders seen in this session. */ }

    function deliver(key: string, label: string, title: string, target?: { sourceType: "task" | "event"; sourceId: string; notificationId?: string }) {
      // Android's scheduled notification is the single OS delivery path.
      if (nativeAlerts) return;
      if (permission !== "granted" || delivered.current.has(key)) return;
      delivered.current.add(key);
      void showAlert(label, title, key, target, alertOwner).catch(() => { delivered.current.delete(key); toast(`${label}: ${title}`); });
    }
    function checkDue() {
      const now = Date.now();
      const previousSize = delivered.current.size;
      // Surface newly generated server notifications in Android's notification
      // shade while DayLoop is running; the in-app center keeps the history.
      for (const item of notificationCenter.data?.items ?? []) {
        const created = Date.parse(item.created_at);
        if (!item.read_at && Number.isFinite(created) && now - created >= 0 && now - created < 90_000) {
          // Android already receives these sources through local schedules.
          // The server entry is retained in the in-app inbox as history.
          if (nativeAlerts && ["task", "habit", "event"].includes(item.source_type ?? "")) continue;
          const kind = item.source_type === "task" || item.source_type === "habit" ? item.source_type : undefined;
          if (permission === "granted" && !delivered.current.has(`inbox:${item.id}`)) {
            delivered.current.add(`inbox:${item.id}`);
            void showAlert(item.title, item.body, `inbox:${item.id}`, {
              sourceType: kind, sourceId: item.source_id ?? undefined, notificationId: item.id,
              clickPath: item.click_path ?? undefined,
            }, alertOwner).catch(() => { delivered.current.delete(`inbox:${item.id}`); });
          }
        }
      }
      for (const task of notificationCenter.data?.tasks ?? []) {
        if (task.due_at && task.status !== "completed" && task.status !== "cancelled" && Date.parse(task.due_at) <= now) {
          const key = `task:${task.id}:${task.due_at}`;
          const freshInboxAlert = (notificationCenter.data?.items ?? []).some((item) =>
            item.source_type === "task" && item.source_id === task.id &&
            now - Date.parse(item.created_at) >= 0 && now - Date.parse(item.created_at) < 90_000);
          if (freshInboxAlert) { delivered.current.add(key); continue; }
          deliver(key, "Task due", task.title, {
            sourceType: "task", sourceId: task.id,
            notificationId: notificationCenter.data?.items.find((item) => item.source_type === "task" && item.source_id === task.id)?.id,
          });
        }
      }
      for (const event of notificationCenter.data?.events ?? []) {
        if (!event.completed_at && Date.parse(event.start_at) <= now && now < Date.parse(event.end_at)) {
          deliver(`event:${event.id}:${event.start_at}`, "Event now", event.title, { sourceType: "event", sourceId: event.id });
        }
      }
      if (previousSize !== delivered.current.size) safeSet(storageKey, JSON.stringify([...delivered.current]));
    }
    checkDue();
    if (nativeAlerts && permission === "granted" && notificationCenter.isSuccess && notificationCenter.data) {
      const future = [
        ...(notificationCenter.data?.tasks ?? []).filter(task => task.status !== "completed" && task.status !== "cancelled").flatMap(task => taskDeadlineAlerts(task, deadlinePrefs)),
        ...(notificationCenter.data?.events ?? []).filter(event => !event.completed_at).map((event) => ({
          key: `event:${event.id}:${event.start_at}`, title: event.priority==="urgent"?"Urgent event":event.priority==="high"?"High-priority event":"Calendar event", body: event.title, priority: event.priority, when: Date.parse(event.start_at),
          sourceType: "event" as const, sourceId: event.id,
        })),
        ...(notificationCenter.data?.native_habits ?? []).map((alert) => ({
          key: alert.key, title: alert.title, body: alert.body, when: Date.parse(alert.scheduled_at),
          sourceType: "habit" as const, sourceId: alert.source_id,
        })),
      ];
      void scheduleUpcomingAlerts(future, alertOwner).catch((error) => toast(error instanceof Error ? error.message : "Could not schedule reminders.", "error"));
    }
    const timer = window.setInterval(checkDue, 30_000);
    return () => window.clearInterval(timer);
  }, [identity, notificationCenter.data, notificationCenter.isSuccess, permission, deadlinePrefs]);

  async function enableAlerts() {
    try {
      const result = await requestAlertPermission();
      setPermission(result);
      if (result === "granted") toast("Notifications enabled");
      else toast(nativeAlerts ? "Allow DayLoop notifications in Android app settings." : "Allow notifications in your browser settings.", "error");
    } catch { toast("Could not request notification permission.", "error"); }
  }

  async function submitFeedback(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const message = feedbackText.trim();
    if (!message) return;
    setFeedbackBusy(true);
    try {
      await apiRequest("/feedback", { method: "POST", body: JSON.stringify({ message, page: location.pathname }) });
      setFeedbackText("");
      setFeedbackOpen(false);
      toast("Thanks — your feedback was sent.");
    } catch (reason) {
      toast(reason instanceof Error ? reason.message : "Could not send feedback.", "error");
    } finally {
      setFeedbackBusy(false);
    }
  }

  // Entry animations replay on route change only.
  useEffect(() => {
    setEntered(true);
    const t = window.setTimeout(() => setEntered(false), 1800);
    window.scrollTo({ top: 0 });
    return () => window.clearTimeout(t);
  }, [location.pathname]);


  const streak = streakOverview.data?.combined?.current ?? 0;
  const focusOverview = streakOverview.data;
  const validFocusDate = focusOverview?.timezone ? habitToday({timezone: focusOverview.timezone}, new Date(deadlineNow)) : focusOverview?.today;
  const focusIsFresh = validFocusDate === focusOverview?.today;
  const refetchStreaks = streakOverview.refetch;
  useEffect(() => {
    if (!focusIsFresh) void refetchStreaks();
  }, [focusIsFresh, validFocusDate, refetchStreaks]);
  const focus = useMemo(() => calculateFocusStreak(
    focusOverview?.habits ?? [], focusOverview?.events ?? [], focusIds, focusIsFresh ? focusOverview?.today : undefined,
    focusOverview?.focus_history_available,
  ), [focusOverview, focusIds, focusIsFresh]);
  const deadlineTasks = (notificationCenter.data?.tasks ?? []).filter(t => t.status !== "completed" && t.status !== "cancelled" && t.due_at);
  const overdue = deadlineTasks.filter(t => Date.parse(t.due_at!) <= deadlineNow).length;
  const approaching = deadlinePrefs.before ? deadlineTasks.filter(t => Date.parse(t.due_at!) > deadlineNow && Date.parse(t.due_at!) <= deadlineNow + deadlinePrefs.before * 60000).length : 0;
  const deadlineCount = overdue + approaching;
  const deadlineLabel = `${overdue} overdue, ${approaching} approaching deadlines`;
  const unreadCount = (notificationCenter.data?.items ?? []).filter((item) => !item.read_at).length;
  const name = profile.data?.display_name?.trim() || profile.data?.username?.trim() || "You";
  
  // Fixed title lookup with type safety and robust route matching
  const routeTitles = [
    ...NAV.map((item) => ({ path: item.to, label: item.label })),
    { path: "/profile", label: "Profile" },
    { path: "/settings", label: "Settings" },
    { path: "/streaks", label: "Streak history" },
  ];
  const title = location.pathname.startsWith("/tasks/") ? "Task details"
    : location.pathname.startsWith("/projects/") ? "Project details"
      : routeTitles.find((item) => location.pathname === item.path || (item.path !== "/" && location.pathname.startsWith(`${item.path}/`)))?.label ?? "DayLoop";

  const dark = theme === "system" ? window.matchMedia("(prefers-color-scheme: dark)").matches : theme === "dark";
  const nextTheme = dark ? "light" : "dark";


  const browseItems = (<nav className="browse-list" aria-label="Workspace sections">
    {[...NAV.filter(item => !mobileShortcuts.has(item.to) && item.to !== "/calendar"),{to:"streaks", label: "Streak history", icon: Flame}]
      .sort((a,b) => a.label.localeCompare(b.label)).map(({to, icon: Icon, label}) =>
        to === "streaks" ? <button className="browse-row" key={to} type="button" data-tour="streaks" onClick={() => {setBrowseOpen(false);setStreakOpen(true);}}><Icon className="ic"/><span>{label}</span></button>
        : <NavLink className="browse-row" data-tour={label.toLowerCase()} key={to} to={to} onClick={() => setBrowseOpen(false)}><Icon className="ic"/><span>{label}</span></NavLink>)}
  </nav>);

  return (
    <div className="app">
      <a className="skip" href="#main">Skip to content</a>
      <nav className={`rail ${collapsed ? "c" : ""} ${browseOpen || tourBrowse ? "dock-browse-open" : ""}`} aria-label="Primary" onTouchStart={event => startPull(event, true)} onTouchEnd={endPull} onTouchCancel={() => { swipeStart.current = null; }}>
        <div className="mobile-dock-track" aria-hidden="true"><span style={{ left: `${(browseOpen || tourBrowse ? 4 : Math.max(0, ["/", "/tasks", "/habits", "/finance"].includes("/" + location.pathname.split("/")[1]) ? ["/", "/tasks", "/habits", "/finance"].indexOf("/" + location.pathname.split("/")[1]) : 4)) * 20 + 10}%` }} /></div>
        <div className="rl">
          <Logo />
          <button className="railbtn" data-tour="sidebar" aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"} onClick={() => setCollapsed((c) => !c)}><ChevronsLeft className="ic" /></button>
        </div>
        {NAV.map((n) => (
          <NavLink key={n.to} to={n.to} data-tour={n.label.toLowerCase()} end={"end" in n ? n.end : false} className={({ isActive }) => `nav ${mobileShortcuts.has(n.to) ? "shortcut" : "secondary"} ${isActive ? "on" : ""}`} title={n.label}>
            <n.icon className="ic" /><span className="lab">{n.label}</span>
            {n.to === "/tasks" && deadlineCount > 0 && <span className={`bdg task-deadline-badge ${overdue ? "is-late" : "is-near"}`} title={deadlineLabel} aria-label={deadlineLabel}>{deadlineCount > 99 ? "99+" : deadlineCount}</span>}

          </NavLink>
        ))}
        <button type="button" data-tour="browse" className={`nav browse-trigger ${mobileShortcuts.has("/" + location.pathname.split("/")[1]) ? "" : "on"}`} aria-haspopup="dialog" aria-expanded={browseOpen} onClick={() => setBrowseOpen(true)}>
          <PanelsTopLeft className="ic" /><span className="lab">Browse</span>
        </button>
        <div className="sp" />
        <button type="button" className="streak" data-tour="streaks" onClick={() => setStreakOpen(true)} aria-label={`Open streak panel. Combined streak ${streak} days`}>
          <span className="fl"><Flame className="ic" /></span>
          {collapsed ? <b className="streak-collapsed-count">{streak}</b> : <div><b>{streak}-day streak</b><div className="sm" style={{ opacity: 0.7 }}>{streak ? "Keep the loop going" : "Check in a habit today"}</div></div>}
        </button>
        <div className="me">
          <button className="av profile-avatar profile-trigger" aria-label="Open profile menu" aria-expanded={profileOpen} onClick={() => setProfileOpen((open) => !open)}><IdentityAvatar/></button>
          <button className="profile-identity lab" onClick={() => navigate("/profile")} style={{ minWidth: 0, flex: 1 }}><b style={{ display: "block", overflow: "hidden", textOverflow: "ellipsis" }}>{name}</b><span className="sm" style={{ opacity: 0.7 }}>{profile.data?.username ? `@${profile.data.username}` : "Your profile"}</span></button>
          {(profileOpen || tourAccount) && createPortal(
            <div ref={profileMenuRef} className="profile-menu profile-menu-portal" role="group" aria-label="Account menu" inert={tourAccount || undefined} aria-hidden={tourAccount || undefined} style={{ left: collapsed ? 78 : 18 }}>
              <div className="profile-menu-heading">
                <IdentityAvatar className="profile-menu-avatar"/>
                <span className="profile-menu-copy">
                  <span className="profile-menu-name-line"><b>{name}</b></span>
                  {profile.data?.username && <small>{"@"+profile.data.username}</small>}
                </span>
                <button className="iconbtn profile-theme-toggle" onClick={()=>setTheme(nextTheme)} aria-label={`Switch to ${nextTheme} theme`}>{dark?<Sun className="ic"/>:<Moon className="ic"/>}</button>
              </div>
              <div className="profile-menu-actions">
                <button data-tour="profile" onClick={() => { setProfileOpen(false); navigate("/profile"); }}>
                  <span className="profile-menu-action-icon"><UserCircle className="ic" /></span>
                  <span><b>Profile</b><small>Account and personal details</small></span>
                </button>
                <button data-tour="settings" onClick={() => { setProfileOpen(false); navigate("/settings"); }}>
                  <span className="profile-menu-action-icon"><Settings className="ic" /></span>
                  <span><b>Settings</b><small>Appearance and preferences</small></span>
                </button>
                <button className="profile-menu-logout" onClick={() => { setProfileOpen(false); onSignOut(); }}>
                  <span className="profile-menu-action-icon"><LogOut className="ic" /></span><span><b>Log out</b><small>End this session securely</small></span>
                </button>
                <button data-tour="feedback" onClick={() => { setProfileOpen(false); setFeedbackOpen(true); }}><span className="profile-menu-action-icon"><MessageSquare className="ic" /></span><span><b>Feedback</b><small>Share your suggestions</small></span></button>

              </div>
            </div>,
            document.body
          )}
        </div>
      </nav>

      <main className={`main ${entered ? "enter" : ""}`} id="main" tabIndex={-1} onTouchStart={event=>startPull(event,false)} onTouchMove={movePull} onTouchEnd={endPull} onTouchCancel={() => { pullStart.current = null; swipeStart.current = null; setPullDistance(0); }}>
        {cacheMessage && <div role="status" className="sm" style={{ padding: 8, textAlign: "center", background: "var(--butter)", color: "var(--ink)" }}>{cacheMessage} <button className="lnk acc" type="button" disabled={refreshing} onClick={() => { setRefreshing(true); void queryClient.invalidateQueries({ refetchType: "active" }).finally(() => setRefreshing(false)); }}>{refreshing ? "Refreshing…" : "Retry"}</button></div>}
        {isNativeMobile && (pullDistance > 0 || refreshing) && <div role="status" aria-live="polite" style={{ textAlign: "center", padding: 8 }}>{refreshing ? "Refreshing…" : pullDistance >= 72 ? "Release to refresh" : "Pull to refresh"}</div>}
        <div className="bar scroll-reactive-header" ref={scrollHeader.bar} data-hidden={scrollHeader.hidden && !notificationsOpen && !profileOpen && !tourAccount}>
          <div className="mobile-header-brand"><ReleaseInfo logo /></div>
          <div className="workspace-release desktop-release"><ReleaseInfo compact /></div>
          <div className="sp2" />
          <button className="kbar" onClick={() => setPaletteOpen(true)} aria-label="Open command palette"><Search className="ic" /><span>Search or jump to…</span><span className="kbd" style={{ flex: "none" }}>⌘K</span></button>
          <button type="button" className="iconbtn header-streak-action" data-active={focus.active}
            aria-haspopup="dialog" aria-expanded={focusOpen}
            aria-label={focus.days === null ? "Choose streak habits" : `Streak habits: ${focus.days} ${focus.days === 1 ? "day" : "days"}. Edit selection`}
            onClick={openFocus}>
            <Flame className="ic" aria-hidden="true" />
            <b aria-hidden="true">{focus.days === null ? "–" : focus.days > 99 ? "99+" : focus.days}</b>
          </button>
          <button className="iconbtn" data-tour="top-calendar" aria-label="Open calendar" onClick={() => navigate("/calendar")}><CalendarDays className="ic" /></button>
          <button className="iconbtn mobile-profile-trigger profile-trigger" aria-label="Open profile menu" aria-expanded={profileOpen} onClick={() => setProfileOpen((open) => !open)}><IdentityAvatar/></button>
          <div ref={notificationRef} style={{ position: "relative" }}>
            <button className="iconbtn" data-tour="notifications" aria-label={`Notifications, ${unreadCount} unread`} onClick={() => setNotificationsOpen((open) => !open)}>
              <Bell className="ic" />
              {unreadCount > 0 && <span className="dot badge-count" aria-label={`${unreadCount} unread notifications`}>{unreadCount > 99 ? "99+" : unreadCount}</span>}
            </button>
            {notificationsOpen && <div className="notification-center" role="dialog" aria-label="Notification center">
              <div className="notification-center-head"><b>Notifications</b><button className="notification-read-all" onClick={() => markAllRead.mutate(undefined as never)} disabled={markAllRead.isPending || unreadCount === 0}><CheckCheck className="ic" />{unreadCount ? "Mark all read" : "All caught up"}</button></div>
              {notificationCenter.isError && <p className="err" role="alert">Could not load notifications. Check your connection and reopen this panel.</p>}
              {permission !== "granted" && <button className="btn sm" onClick={() => void enableAlerts()}>{nativeAlerts ? "Enable Android notifications" : "Enable browser alerts"}</button>}
              {permission === "denied" && <p className="mute sm">{nativeAlerts ? "If permission was previously denied, open Android Settings → Apps → DayLoop → Notifications to allow alerts." : "Notifications are blocked. Change permission in browser site settings."}</p>}
              <div className="notification-section"><b>Now</b>
                {(notificationCenter.data?.tasks ?? []).filter((task) => task.due_at && new Date(task.due_at) <= new Date()).slice(0, 8).map((task) => <button key={`task-${task.id}`} className="notification-row is-overdue" onClick={() => navigate(`/tasks/${encodeURIComponent(task.id)}`)}><span className="notification-kind">Due</span><span><b>{task.title}</b><small>{task.due_at ? `Overdue · ${new Date(task.due_at).toLocaleString()}` : "Due now"}</small></span></button>)}
                {(notificationCenter.data?.upcoming ?? []).filter((job) => job.source_type === "habit" && Date.parse(job.scheduled_at) <= Date.now()).slice(0, 8).map((job) => <button key={`due-habit-${job.id}`} className="notification-row is-overdue" onClick={() => navigate(job.source_id ? `/habits?highlight=${encodeURIComponent(job.source_id)}` : "/habits")}><span className="notification-kind">Habit</span><span><b>{job.title}</b><small>{job.body}</small></span></button>)}
              </div>
              <div className="notification-section"><b>Today</b>
                {(notificationCenter.data?.events ?? []).filter((event) => new Date(event.start_at).toDateString() === new Date().toDateString()).map((event) => <button key={`event-${event.id}`} className={"notification-row"+(event.priority==="high"||event.priority==="urgent"?" priority-critical":"")} onClick={() => navigate(`/calendar?highlight=${encodeURIComponent(event.id)}`)}><span className="notification-kind">{event.priority==="urgent"?"Urgent":event.priority==="high"?"High":"Event"}</span><span><b>{event.title}</b><small>{new Date(event.start_at).toLocaleTimeString()}</small></span></button>)}
                {(notificationCenter.data?.items ?? []).filter((item) => !item.read_at).slice(0, 6).map((item) => <button key={item.id} className="notification-row" onClick={() => navigate(item.source_type === "task" && item.source_id ? `/tasks/${item.source_id}` : item.source_type === "habit" && item.source_id ? `/habits?highlight=${item.source_id}` : item.source_type === "event" && item.source_id ? `/calendar?highlight=${item.source_id}` : item.click_path ?? "/")}><span className="notification-kind">Update</span><span><b>{item.title}</b><small>{item.body}</small></span><span className="notification-dismiss" role="button" aria-label={`Dismiss ${item.title}`} onClick={(event) => { event.stopPropagation(); dismissNotification.mutate(item.id); }}>×</span></button>)}
              </div>
              <div className="notification-section"><b>Upcoming</b>
                {(notificationCenter.data?.upcoming ?? []).filter((job) => job.source_type === "habit").slice(0, 8).map((job) => <button key={job.id} className="notification-row" onClick={() => navigate("/habits")}><span className="notification-kind">Habit</span><span><b>{job.title}</b><small>{new Date(job.scheduled_at).toLocaleString()}</small></span></button>)}
                {(notificationCenter.data?.events ?? []).filter((event) => new Date(event.start_at) > new Date()).slice(0, 8).map((event) => <button key={`upcoming-${event.id}`} className={"notification-row"+(event.priority==="high"||event.priority==="urgent"?" priority-high":"")} onClick={() => navigate(`/calendar?highlight=${encodeURIComponent(event.id)}`)}><span className="notification-kind">{event.priority==="urgent"?"Urgent":event.priority==="high"?"High":"Event"}</span><span><b>{event.title}</b><small>{new Date(event.start_at).toLocaleString()}</small></span></button>)}
              </div>
            </div>}
          </div>
        </div>
        <Suspense fallback={<div className="route-loading" role="status"><span className="orbit" aria-hidden="true"><i /><i /><i /></span><span>Loading page…</span></div>}>
          <Outlet />
        </Suspense>
      </main>
      {feedbackOpen && <Modal title="Send feedback" onClose={() => setFeedbackOpen(false)}>
        <form className="feedback-form" onSubmit={submitFeedback}>
          <p className="mute">Tell us what feels confusing, missing or harder than it should be. The current page is attached automatically.</p>
          <div className="field"><label htmlFor="feedback-message">Feedback</label><textarea id="feedback-message" rows={6} maxLength={4000} required autoFocus value={feedbackText} onChange={(event) => setFeedbackText(event.target.value)} placeholder="What should DayLoop improve?" /></div>
          <div className="row sb"><span className="mono">{location.pathname}</span><button className="btn pri" disabled={feedbackBusy || feedbackText.trim().length < 3}><MessageSquare className="ic" />{feedbackBusy ? "Sending…" : "Send feedback"}</button></div>
        </form>
      </Modal>}
      {tourBrowse ? createPortal(
        <section className="dl-tour-browse-panel" aria-hidden="true" inert>
          <h2>Browse workspace</h2>
          {browseItems}
        </section>, document.body
      ) : browseOpen && <Modal title="Browse workspace" onClose={() => setBrowseOpen(false)}>{browseItems}</Modal>}
      {focusOpen && <Modal title="Choose streak habits" className="focus-streak-dialog" onClose={() => setFocusOpen(false)}>
        <p className="mute">Your streak counts a day when all selected habits due that day meet their targets. Days with none due don’t break it.</p>
        {streakOverview.isPending && <p role="status">Loading habits…</p>}
        {streakOverview.isError && !focusOverview && <p role="alert">Could not load habits. <button type="button" className="btn" onClick={() => void streakOverview.refetch()}>Retry</button></p>}
        {focusOverview && (focusOverview.habits.length > 0
          ? <fieldset className="focus-streak-choices">
              <legend className="sr-only">Habits to track</legend>
              {focusOverview.habits.map(habit => <label key={habit.habit_id} className="focus-streak-choice">
                <input type="checkbox" checked={focusDraft.includes(habit.habit_id)} onChange={event => {
                  const checked = event.currentTarget.checked;
                  setFocusDraft(previous => checked ? [...previous, habit.habit_id] : previous.filter(id => id !== habit.habit_id));
                }} />
                <span>{habit.name}</span>
              </label>)}
            </fieldset>
          : <p>No habits to track yet. Create one in Habits first.</p>)}
        {focusIds.length > 0 && focus.days === null && focusOverview?.focus_history_available === false &&
          <p className="sm mute">Streak history isn’t available offline. Reconnect to see the full count.</p>}
        <footer className="focus-streak-footer">
          <button type="button" className="btn" onClick={() => { setFocusOpen(false); setStreakOpen(true); }}>View streak history</button>
          <button type="button" className="btn pri" disabled={!focusOverview || streakOverview.isError}
            onClick={() => saveFocus(focusOverview?.habits.map(habit => habit.habit_id).filter(id => focusDraft.includes(id)) ?? [])}>Save selection</button>
        </footer>
      </Modal>}
      {streakOpen && <Modal title="Streak overview" onClose={() => setStreakOpen(false)}>
        <Suspense fallback={<p role="status">Loading streak history…</p>}><StreakHistoryContent /></Suspense>
      </Modal>}
      {paletteOpen && <Palette onClose={() => setPaletteOpen(false)} />}
      <Toaster />
    </div>
  );
}

type Cmd = { id: string; label: string; hint: string; icon: ReactNode; run: () => void };

function Palette({ onClose }: { onClose: () => void }) {
  const [q, setQ] = useState("");
  const [idx, setIdx] = useState(0);
  const navigate = useNavigate();
  const search = useSearch(q.trim());

  const go = (to: string) => () => { navigate(to); onClose(); };
  const base: Cmd[] = useMemo(() => [
    ...NAV.map((n) => ({ id: n.to, label: `Go to ${n.label}`, hint: "Page", icon: <n.icon className="ic" />, run: go(n.to) })),
    { id: "settings", label: "Go to Settings", hint: "Account", icon: <Settings className="ic" />, run: go("/settings") },

    { id: "nt", label: "Create task", hint: "Create", icon: <Plus className="ic" />, run: go("/tasks?new=1") },
    { id: "np", label: "Create project", hint: "Create", icon: <Plus className="ic" />, run: go("/projects?new=1") },
    { id: "ng", label: "Create goal", hint: "Create", icon: <Plus className="ic" />, run: go("/projects?new=goal") },
    { id: "ntr", label: "Create tracker", hint: "Create", icon: <Plus className="ic" />, run: go("/trackers?new=1") },
    { id: "nh", label: "Create habit", hint: "Create", icon: <Plus className="ic" />, run: go("/habits?new=1") },
    { id: "nn", label: "Create note", hint: "Create", icon: <Plus className="ic" />, run: go("/notes?new=1") },
    { id: "nf", label: "Add transaction", hint: "Create", icon: <Plus className="ic" />, run: go("/finance?new=1") },
    { id: "ne", label: "Add event", hint: "Create", icon: <Plus className="ic" />, run: go("/calendar?new=1") },
    // eslint-disable-next-line react-hooks/exhaustive-deps
  ], []);
  const getRoute = (type: string, id: string) => {
    if (type === "task") return `/tasks/${id}`;
    if (type === "project") return `/projects/${id}`;
    if (type === "note") return `/notes?open=${id}`;
    if (type === "habit") return "/habits";
    return "/projects";
  };
  const found: Cmd[] = (search.data ?? []).map((r) => ({ id: r.entity_type + r.id, label: r.title, hint: r.entity_type, icon: <ArrowUpRight className="ic" />, run: go(getRoute(r.entity_type, r.id)) }));
  const filtered = [...base.filter((c) => c.label.toLowerCase().includes(q.toLowerCase())), ...found].slice(0, 12);
  useEffect(() => setIdx(0), [q]);

  const onKey = (e: React.KeyboardEvent) => {
    if (e.nativeEvent.isComposing) return;
    if (e.key === "ArrowDown") { e.preventDefault(); setIdx((i) => Math.min(filtered.length - 1, i + 1)); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setIdx((i) => Math.max(0, i - 1)); }
    else if (e.key === "Enter") filtered[idx]?.run();
  };
  return (
    <Modal title="Search workspace" onClose={onClose}>
      <div className="command-list">
        <input data-initial-focus role="combobox" aria-expanded="true" aria-controls="command-results" aria-autocomplete="list" aria-activedescendant={filtered[idx] ? `command-${idx}` : undefined} onKeyDown={onKey} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search commands, tasks, notes…" aria-label="Search" />
        <ul role="listbox" id="command-results" aria-label="Search results">
          {filtered.map((c, i) => <li key={c.id} id={`command-${i}`} role="option" aria-selected={i === idx} className={i === idx ? "on" : ""} onMouseEnter={() => setIdx(i)} onClick={c.run}>{c.icon}<span>{c.label}</span><small>{c.hint}</small></li>)}
        </ul>
        {!filtered.length && <p role="status">{search.isFetching ? "Searching…" : "No matches"}</p>}
        <div className="foot"><span><Command className="ic" style={{ width: 12, height: 12, display: "inline" }} /> ↑↓ navigate</span><span>↵ open</span><span>esc close</span></div>
      </div>
    </Modal>
  );
}
