import { Fragment, useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import {
  BrowserRouter,
  Link,
  NavLink,
  Route,
  Routes,
  useLocation,
  useNavigate,
} from "react-router-dom";
import {
  ChevronRight,
  ClipboardCheck,
  FileJson,
  ScanSearch,
  GitBranch,
  LayoutDashboard,
  LibraryBig,
  LogIn,
  LogOut,
  Menu as MenuIcon,
  NotebookPen,
  RotateCcw,
  Search,
  X,
} from "lucide-react";
import { PathsPage, PathPage } from "./Curriculum";
import { KnowledgePage } from "./Knowledge";
import { ContentPage } from "./ContentPage";
import { AssessmentsPage } from "./Assessments";
import { AttemptPage } from "./AssessmentAttempt";
import { OverviewPage } from "./Overview";
import { NotebookPage } from "./Notebook";
import { ReviewPage } from "./ReviewPage";
import { BlindStudies } from "./BlindStudies";
import { AuthoringPage } from "./Authoring";
import { Empty, ErrorMessage, Loading } from "./components";
import { CrumbProvider } from "./CrumbProvider";
import { useCrumbTrail } from "./crumbs";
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

function Rail({ open, onClose }: { open: boolean; onClose: () => void }) {
  const session = useSession();
  const navItems = session.isAuthenticated ? [...PUBLIC_NAV, ...PERSONAL_NAV] : PUBLIC_NAV;
  return (
    <aside className={`rail ${open ? "open" : ""}`}>
      <Link className="brand" to="/" onClick={onClose}>
        Pathiel
      </Link>
      <nav className="nav-group" aria-label="Workspace">
        <div className="nav-label">Workspace</div>
        {navItems.map((item) => (
          <NavLink
            key={item.to}
            to={item.to}
            end={item.to === "/"}
            onClick={onClose}
            className={navLinkClass}
          >
            <item.icon size={17} />
            {item.label}
          </NavLink>
        ))}
      </nav>
      {session.canAuthor && (
        <nav className="nav-group" aria-label="Content">
          <div className="nav-label">Content</div>
          <NavLink to="/authoring" className={navLinkClass} onClick={onClose}>
            <FileJson size={17} />
            Authoring
          </NavLink>
          <NavLink to="/studies" className={navLinkClass} onClick={onClose}>
            <ScanSearch size={17} />
            Blind studies
          </NavLink>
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
      <Route path="/assessments" element={<AssessmentsPage />} />
      <Route path="/assessments/attempt/:id" element={<AttemptPage />} />
      <Route path="/notebook" element={<NotebookPage />} />
      <Route path="/review" element={<ReviewPage />} />
      <Route path="/studies/:studyId?" element={<BlindStudies />} />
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
      <WorkspaceShell />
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
