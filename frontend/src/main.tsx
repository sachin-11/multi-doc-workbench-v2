import { StrictMode, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { AdminPage } from "./admin/AdminPage";
import { App } from "./App";
import "./styles.css";

const PAGES = [
  { path: "/", label: "Workbench" },
  { path: "/admin", label: "Evaluation" },
];

function Root() {
  const [path, setPath] = useState(window.location.pathname);
  const isAdmin = path.replace(/\/$/, "") === "/admin";

  useEffect(() => {
    const update = () => setPath(window.location.pathname);
    window.addEventListener("popstate", update);
    return () => window.removeEventListener("popstate", update);
  }, []);

  return (
    <>
      <header className="topbar">
        <span className="brand">Multi-Document Workbench</span>
        <nav aria-label="Main">
          {PAGES.map((page) => (
            <a
              key={page.path}
              href={page.path}
              aria-current={(page.path === "/admin") === isAdmin ? "page" : undefined}
              onClick={(event) => {
                if (event.ctrlKey || event.metaKey || event.shiftKey) return;
                event.preventDefault();
                window.history.pushState(null, "", page.path);
                setPath(page.path);
              }}
            >
              {page.label}
            </a>
          ))}
        </nav>
      </header>
      {/* Stays mounted, so that switching pages doesn't lose a result that cost money. */}
      <div hidden={isAdmin}>
        <App />
      </div>
      {isAdmin && <AdminPage />}
    </>
  );
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <Root />
  </StrictMode>,
);
