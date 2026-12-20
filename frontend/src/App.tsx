import { Fragment, useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import {
  BrowserRouter,
  Link,
  Route,
  Routes,
  useLocation,
  useMatch,
  useNavigate,
} from "react-router-dom";
import {
  ChevronRight,
  ClipboardCheck,
  CircleHelp,
  GitBranch,
  LayoutDashboard,
  LibraryBig,
  LogIn,
  LogOut,
  Menu as MenuIcon,
  NotebookPen,
  RotateCcw,
  Search,
  SlidersHorizontal,
  X,
} from "lucide-react";
import { PathPage } from "./Curriculum";
import { PathsPage } from "./PathIndex";
import { KnowledgePage } from "./Knowledge";
import { ContentPage } from "./ContentPage";
import { EmbedLessonPage } from "./EmbedLessonPage";
import { AssessmentsPage } from "./Assessments";
import { AttemptPage } from "./AssessmentAttempt";
import { OverviewPage } from "./Overview";
import { NotebookPage } from "./Notebook";
import { ReviewPage } from "./ReviewPage";
import { AuthoringPage } from "./Authoring";
import { Empty, ErrorMessage, Loading, Segmented } from "./components";
import { CrumbProvider } from "./CrumbProvider";
import { useCrumbTrail } from "./crumbs";
import { isWorkspaceNavActive } from "./navState";
import { SessionProvider } from "./SessionProvider";
import { useSession } from "./sessionContext";
import { useAuth } from "./useAuth";

const PUBLIC_NAV = [
  { label: "Overview", to: "/", icon: LayoutDashboard },
  { label: "Learning paths", to: "/paths", icon: GitBranch },
  { label: "Knowledge", to: "/knowledge", icon: LibraryBig },
  { label: "Assessments", to: "/assessments", icon: ClipboardCheck },
];

const PERSONAL_NAV = [
  { label: "Notebook", to: "/notebook", icon: NotebookPen },
  { label: "Review", to: "/review", icon: RotateCcw },
];

const navLinkClass = ({ isActive }: { isActive: boolean }) =>
  `nav-link ${isActive ? "active" : ""}`;

function RailFooter() {
  const session = useSession();
  if (session.isAnonymous) {
    return (
      <div className="rail-footer">
        <span className="avatar" aria-hidden="true">
          G
        </span>
        <span className="grow truncate">Guest</span>
        <button type="button" className="btn btn-secondary btn-sm" onClick={session.signIn}>
          <LogIn size={14} /> Sign in
        </button>
      </div>
    );
  }
  const signedIn = session.status === "signedIn";
  return (
    <div className="rail-footer">
      <span className="avatar" aria-hidden="true">
        {signedIn ? session.username.slice(0, 1).toUpperCase() : "L"}
      </span>
      <span className="grow truncate">{signedIn ? session.username : "Local workspace"}</span>
      {signedIn && (
        <button
          type="button"
          className="icon-button"
          aria-label="Sign out"
          onClick={session.signOut}
        >
          <LogOut size={15} />
        </button>
      )}
    </div>
  );
}

const PROFILES = [
  { value: "learner", label: "Learner" },
  { value: "author", label: "Author" },
] as const;

const AUTHOR_NAV = [
  { kind: "", label: "All content", icon: LibraryBig },
  { kind: "widget", label: "Widgets", icon: SlidersHorizontal },
  { kind: "question", label: "Questions", icon: CircleHelp },
  { kind: "assessment", label: "Assessments", icon: ClipboardCheck },
];

function AuthorNav({ onClose }: { onClose: () => void }) {
  const kind = new URLSearchParams(useLocation().search).get("kind") ?? "";
  return (
    <nav className="nav-group" aria-label="Authoring">
      {AUTHOR_NAV.map((item) => (
        <Link
          key={item.kind}
          className={navLinkClass({ isActive: kind === item.kind })}
          aria-current={kind === item.kind ? "page" : undefined}
          to={item.kind ? "/authoring?kind=" + item.kind : "/authoring"}
          onClick={onClose}
        >
          <item.icon size={17} />
          {item.label}
        </Link>
      ))}
    </nav>
  );
}

function Rail({ open, onClose }: { open: boolean; onClose: () => void }) {
  const session = useSession();
  const navItems = session.isAuthenticated ? [...PUBLIC_NAV, ...PERSONAL_NAV] : PUBLIC_NAV;
  const location = useLocation();
  const navigate = useNavigate();
  // Each profile already has its own routes. Keep the last page in each one
  // without changing the signed-in actor or storing a second session.
  const profile = useMatch("/authoring") ? "author" : "learner";
  const pages = useRef({ learner: "/", author: "/authoring" });
  useEffect(() => {
    pages.current[profile] = location.pathname + location.search + location.hash;
  }, [location, profile]);
  const switchProfile = useCallback(
    (next: "author" | "learner") => {
      if (next !== profile) navigate(pages.current[next]);
      onClose();
    },
    [profile, navigate, onClose]
  );
  return (
    <aside className={`rail ${open ? "open" : ""}`}>
      <Link className="brand" to="/" onClick={onClose}>
        Pathiel
      </Link>
      {session.canAuthor && (
        <Segmented
          label="Switch profile"
          options={PROFILES}
          value={profile}
          onChange={switchProfile}
        />
      )}
      {session.canAuthor && profile === "author" ? (
        <AuthorNav onClose={onClose} />
      ) : (
        <nav className="nav-group" aria-label="Workspace">
          <div className="nav-label">Workspace</div>
          {navItems.map((item) => {
            const active = isWorkspaceNavActive(item.to, location.pathname, location.search);
            return (
              <Link
                key={item.to}
                to={item.to}
                onClick={onClose}
                aria-current={active ? "page" : undefined}
                className={navLinkClass({ isActive: active })}
              >
                <item.icon size={17} />
                {item.label}
              </Link>
            );
          })}
        </nav>
      )}
      <RailFooter />
    </aside>
  );
}

function Breadcrumbs() {
  const crumbs = useCrumbTrail();
  return (
    <nav className="crumbs" aria-label="Location">
      {crumbs.map((c, i) => (
        <Fragment key={`${c.label}-${i}`}>
          {i > 0 && <ChevronRight size={14} className="crumb-sep" aria-hidden="true" />}
          {c.to && i < crumbs.length - 1 ? (
            <Link to={c.to}>{c.label}</Link>
          ) : (
            <span aria-current={i === crumbs.length - 1 ? "page" : undefined}>{c.label}</span>
          )}
        </Fragment>
      ))}
    </nav>
  );
}

function GlobalSearch() {
  const [query, setQuery] = useState("");
  const navigate = useNavigate();
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      const typing = target.closest("input, textarea, select, [contenteditable]");
      if (e.key === "/" && !typing) {
        e.preventDefault();
        input.current?.focus();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    navigate(`/knowledge?q=${encodeURIComponent(query.trim())}`);
    setQuery("");
    input.current?.blur();
  }

  return (
    <form className="global-search" role="search" onSubmit={onSubmit}>
      <Search size={15} aria-hidden="true" />
      <input
        ref={input}
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder="Search the library"
        aria-label="Search the library"
      />
      <kbd aria-hidden="true">/</kbd>
    </form>
  );
}

function NotFound() {
  return <Empty action={<Link to="/">Go to overview</Link>}>This page doesn’t exist.</Empty>;
}

function WorkspaceRoutes() {
  return (
    <Routes>
      <Route path="/" element={<OverviewPage />} />
      <Route path="/paths" element={<PathsPage />} />
      <Route path="/paths/:id" element={<PathPage />} />
      <Route path="/knowledge" element={<KnowledgePage />} />
      <Route path="/knowledge/:id" element={<ContentPage />} />
      <Route path="/widgets/:id" element={<ContentPage />} />
      <Route path="/assessments" element={<AssessmentsPage />} />
      <Route path="/assessments/attempt/:id" element={<AttemptPage />} />
      <Route path="/notebook" element={<NotebookPage />} />
      <Route path="/review" element={<ReviewPage />} />
      <Route path="/authoring" element={<AuthoringPage />} />
      <Route path="*" element={<NotFound />} />
    </Routes>
  );
}

function ScrollReset() {
  const { pathname } = useLocation();
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [pathname]);
  return null;
}

function WorkspaceShell() {
  const [menu, setMenu] = useState(false);
  const session = useSession();
  const closeMenu = useCallback(() => setMenu(false), []);

  if (session.status === "loading") {
    return <Loading />;
  }

  return (
    <div className="app">
      <ScrollReset />
      <Rail open={menu} onClose={closeMenu} />
      {menu && (
        <button
          type="button"
          className="rail-scrim"
          aria-label="Close navigation"
          onClick={closeMenu}
        />
      )}
      <div className="workspace">
        <header className="topbar">
          <button
            type="button"
            className="icon-button rail-toggle"
            aria-label={menu ? "Close navigation" : "Open navigation"}
            onClick={() => setMenu((open) => !open)}
          >
            {menu ? <X size={18} /> : <MenuIcon size={18} />}
          </button>
          <Breadcrumbs />
          <GlobalSearch />
        </header>
        <main className="main">
          <ErrorMessage error={session.error} />
          <WorkspaceRoutes key={`${session.status}:${session.role}`} />
        </main>
      </div>
    </div>
  );
}

function Shell() {
  const { auth, signIn, signOut } = useAuth();
  return (
    <SessionProvider auth={auth} signIn={signIn} signOut={signOut}>
      <Routes>
        <Route path="/embed/lesson/:id" element={<EmbedLessonPage />} />
        <Route path="*" element={<WorkspaceShell />} />
      </Routes>
    </SessionProvider>
  );
}

export default function App() {
  return (
    <BrowserRouter>
      <CrumbProvider>
        <Shell />
      </CrumbProvider>
    </BrowserRouter>
  );
}
