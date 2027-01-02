import { useLocation } from "react-router";
import { useEffect } from "react";

const NotFound = () => {
  const location = useLocation();

  useEffect(() => {
    console.error(
      "404 Error: User attempted to access non-existent route:",
      location.pathname
    );
  }, [location.pathname]);

  return (
    <div className="min-h-screen flex items-center justify-center bg-surface-canvas text-ink-primary p-4">
      <div className="text-center p-8 rounded-2xl border border-line-subtle bg-surface-card shadow-sm">
        <h1 className="text-5xl font-bold font-display mb-4 text-amber-300">404</h1>
        <p className="text-xl text-ink-secondary mb-6">Page not found</p>
        <a href="/" className="text-sky-300 underline hover:opacity-85 rounded focus-ring transition">
          Return to Home
        </a>
      </div>
    </div>
  );
};

export default NotFound;
