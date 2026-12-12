import { useCallback, useState, type FormEvent } from "react";
import { BrowserRouter, Link, NavLink, Route, Routes, useNavigate } from "react-router-dom";
import {
  BookOpen,
  ClipboardCheck,
  FileJson,
  GitBranch,
  LayoutDashboard,
  LibraryBig,
  LogIn,
  LogOut,
  Menu,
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
import { OverviewPage, NotebookPage } from "./Learner";
import { ReviewPage } from "./ReviewPage";
import { AuthoringPage } from "./Authoring";
import { ErrorMessage, Loading, Panel } from "./components";
import { useAuth, type AuthState } from "./useAuth";

const NAV_ITEMS = [
  { label: "Overview", to: "/", icon: LayoutDashboard },
  { label: "Learning paths", to: "/paths", icon: GitBranch },
  { label: "Knowledge", to: "/knowledge", icon: LibraryBig },
  { label: "Assessments", to: "/assessments", icon: ClipboardCheck },
  { label: "Notebook", to: "/notebook", icon: NotebookPen },
  { label: "Review", to: "/review", icon: RotateCcw },
];

const navLinkClass = ({ isActive }: { isActive: boolean }) =>
  `nav-link ${isActive ? "active" : ""}`;

function SidebarFooter({ auth, onSignOut }: { auth: AuthState; onSignOut: () => void }) {
  if (auth.status === "signedIn") {
    return (
      <div className="sidebar-bottom">
        <span className="local-dot" />
        <div className="grow">
          <strong>{auth.username}</strong>
          <small>Ahara account</small>
        </div>
        <button
          type="button"
          className="button small quiet"
          aria-label="Sign out"
          onClick={onSignOut}
        >
          <LogOut size={15} />
        </button>
      </div>
    );
  }
  return (
    <div className="sidebar-bottom">
      <span className="local-dot" />
      <div>
        <strong>Local workspace</strong>
        <small>Development mode</small>
      </div>
    </div>
  );
}

function Sidebar({
  menu,
  auth,
  onClose,
  onSignOut,
}: {
  menu: boolean;
  auth: AuthState;
  onClose: () => void;
  onSignOut: () => void;
}) {
  return (
    <aside className={`sidebar ${menu ? "mobile-open" : ""}`}>
      <Link className="brand" to="/" onClick={onClose}>
        <span className="brand-mark">
          <BookOpen size={24} strokeWidth={1.7} />
        </span>
        <span>
          <strong>Pathiel</strong>
          <small>Learning workspace</small>
        </span>
      </Link>
      <div className="nav-group">
        <div className="nav-label">Workspace</div>
        {NAV_ITEMS.map((item) => (
          <NavLink
            key={item.to}
            to={item.to}
            end={item.to === "/"}
            onClick={onClose}
            className={navLinkClass}
          >
            <item.icon size={19} />
            {item.label}
          </NavLink>
        ))}
      </div>
      <div className="nav-group">
        <div className="nav-label">Content</div>
        <NavLink to="/authoring" className={navLinkClass} onClick={onClose}>
          <FileJson size={19} />
          Authoring
        </NavLink>
      </div>
      <SidebarFooter auth={auth} onSignOut={onSignOut} />
    </aside>
  );
}

function SignInGate({ error, onSignIn }: { error: string | null; onSignIn: () => void }) {
  return (
    <main className="main-content">
      <Panel title="Sign in to Pathiel" subtitle="Uses your shared Ahara account">
        <ErrorMessage error={error} />
        <div className="actions">
          <button type="button" className="button primary" onClick={onSignIn}>
            <LogIn size={16} /> Sign in with Ahara
          </button>
        </div>
      </Panel>
    </main>
  );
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
      <Route path="/authoring" element={<AuthoringPage />} />
      <Route
        path="*"
        element={
          <div className="empty">
            <BookOpen />
            <h2>Page not found</h2>
            <Link to="/">Return to overview</Link>
          </div>
        }
      />
    </Routes>
  );
}

function Shell() {
  const [query, setQuery] = useState("");
  const [menu, setMenu] = useState(false);
  const navigate = useNavigate();
  const { auth, signIn, signOut } = useAuth();
  const closeMenu = useCallback(() => setMenu(false), []);

  function onSearch(e: FormEvent) {
    e.preventDefault();
    navigate(`/knowledge?q=${encodeURIComponent(query)}`);
  }

  if (auth.status === "loading") {
    return (
      <main className="main-content">
        <Loading />
      </main>
    );
  }
  if (auth.status === "signedOut") {
    return <SignInGate error={auth.error} onSignIn={signIn} />;
  }

  return (
    <div className="app-shell">
      <Sidebar menu={menu} auth={auth} onClose={closeMenu} onSignOut={signOut} />
      {menu && (
        <button
          type="button"
          className="mobile-overlay"
          aria-label="Close navigation"
          onClick={closeMenu}
        />
      )}
      <div className="main-shell">
        <header className="topbar">
          <button
            type="button"
            className="mobile-toggle button quiet"
            aria-label="Navigation"
            onClick={() => setMenu((open) => !open)}
          >
            {menu ? <X size={23} /> : <Menu size={23} />}
          </button>
          <form className="global-search" onSubmit={onSearch}>
            <Search size={18} />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search the knowledge library…"
              aria-label="Global knowledge search"
            />
          </form>
          <div className="topbar-label">Personal learning system</div>
        </header>
        <main className="main-content">
          <WorkspaceRoutes />
        </main>
      </div>
    </div>
  );
}

export default function App() {
  return (
    <BrowserRouter>
      <Shell />
    </BrowserRouter>
  );
}
