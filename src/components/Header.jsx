import { useState, useEffect, useRef } from "react";
import { Link, useLocation } from "react-router-dom";
import { Menu, X, Sun, Moon } from "lucide-react";
import { m, AnimatePresence } from "framer-motion";
import UserMenu from "./layouts/header/UserMenu";
import UserMenuMobile from "./layouts/header/UserMenuMobile";
import { useAuth } from "../contexts/AuthContext";
import logo from "../assets/logo_2.png";

const NAV_ITEMS = [
  { name: "Inicio", path: "/" },
  { name: "Oportunidades", path: "/edutracker" },
  { name: "Nosotros", path: "/nosotros" },
  { name: "Únete", path: "/unete" },
];

export default function Header() {
  const [isOpen, setIsOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const { isAuthenticated, loading: authLoading } = useAuth();
  const location = useLocation();
  const drawerRef = useRef(null);

  /* Scroll shadow */
  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 8);
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  /* Cerrar al navegar */
  useEffect(() => {
    setIsOpen(false);
  }, [location]);

  /* Cerrar con Escape */
  useEffect(() => {
    const onKey = (e) => {
      if (e.key === "Escape") setIsOpen(false);
    };
    if (isOpen) document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [isOpen]);

  /* Bloquear scroll del body */
  useEffect(() => {
    document.body.style.overflow = isOpen ? "hidden" : "";
    return () => {
      document.body.style.overflow = "";
    };
  }, [isOpen]);

  const isActive = (path) =>
    path === "/"
      ? location.pathname === "/"
      : location.pathname.startsWith(path);

  return (
    <>
      <header
        className={`fixed top-0 inset-x-0 z-50 transition-all duration-500
          ${
            scrolled
              ? "bg-white/85 backdrop-blur-xl border-b border-slate-200/80 shadow-sm shadow-black/5"
              : "bg-white/60 backdrop-blur-lg border-b border-slate-100/40"
          }`}
      >
        <nav className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between">
          {/* ── Logo ── */}
          <Link to="/" className="flex items-center flex-shrink-0 group">
              <img
                src={logo}
                alt="EDU-US"
                className="h-10 w-auto object-contain transition-transform duration-200 group-hover:scale-105"
                width="120"
                height="40"
              />
          </Link>

          {/* ── Desktop nav ── */}
          <ul className="hidden md:flex items-center gap-1">
            {NAV_ITEMS.map((item) => {
              const active = isActive(item.path);
              return (
                <li key={item.path}>
                  <Link
                    to={item.path}
                    className={`relative px-4 py-2 text-sm font-medium transition-colors duration-200 block 
                      ${
                        active
                          ? "text-primary"
                          : "text-gray-600 hover:text-primary"
                      }
                      `}
                  >
                    {item.name}
                    {/* Indicador activo con shared-layout animation */}
                    {active && (
                      <m.span
                        layoutId="nav-indicator"
                        className="absolute bottom-0 left-4 right-4 h-0.5 bg-primary rounded-full"
                        transition={{
                          type: "spring",
                          stiffness: 380,
                          damping: 30,
                        }}
                      />
                    )}
                  </Link>
                </li>
              );
            })}
          </ul>

          {/* ── Desktop CTA ── */}
          <div className="hidden md:flex items-center gap-3">
            {/* <button type="button"
              onClick={toggleDarkMode}
              className={`p-2 rounded-xl border transition-colors duration-200 ${
                isDark
                  ? "bg-gray-800 border-gray-700 text-yellow-400 hover:bg-gray-700"
                  : "bg-gray-100 border-gray-200 text-gray-600 hover:bg-gray-200"
              }`}
              aria-label="Cambiar tema"
            >
              {isDark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button> */}

            {authLoading ? (
              <div
                className="h-9 w-28 rounded-xl bg-gray-200/70 animate-pulse"
                aria-hidden="true"
              />
            ) : isAuthenticated ? (
              <UserMenu />
            ) : (
              <Link
                to="/login"
                className="inline-flex items-center justify-center bg-primary text-white text-sm font-semibold px-5 py-2 rounded-xl hover:bg-primary/90 active:scale-95 transition-all duration-150 shadow-sm shadow-primary/25"
              >
                Iniciar sesión
              </Link>
            )}
          </div>

          {/* ── Mobile hamburger ── */}
          <button
            type="button"
            onClick={() => setIsOpen(true)}
            className="md:hidden p-2 rounded-lg text-gray-600 hover:text-gray-900 hover:bg-black/5 active:bg-black/10 transition-colors"
            aria-label="Abrir menú"
            aria-expanded={isOpen}
          >
            <Menu className="h-5 w-5" />
          </button>
        </nav>
      </header>

      {/* ── Mobile drawer ── */}
      {/* Backdrop */}
      <div
        onClick={() => setIsOpen(false)}
        aria-hidden="true"
        className={`fixed inset-0 z-40 bg-black/30 backdrop-blur-sm transition-opacity duration-300 md:hidden ${
          isOpen
            ? "opacity-100 pointer-events-auto"
            : "opacity-0 pointer-events-none"
        }`}
      />

      {/* Panel */}
      <aside
        ref={drawerRef}
        role="dialog"
        aria-modal="true"
        aria-label="Menú de navegación"
        aria-hidden={!isOpen}
        inert={!isOpen}
        className={`fixed top-0 right-0 z-50 h-full w-72 bg-white/95 backdrop-blur-xl shadow-2xl border-l border-black/5 flex flex-col md:hidden transition-[transform,visibility] duration-300 ease-out ${
          isOpen ? "translate-x-0 visible" : "translate-x-full invisible"
        }`}
      >
        {/* Drawer header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-gray-100">
          <img src={logo} alt="EDU-US" className="h-9 w-auto object-contain" width="108" height="36" />
          <button
            type="button"
            onClick={() => setIsOpen(false)}
            className="p-1.5 rounded-lg hover:bg-gray-100 active:bg-gray-200 transition-colors"
            aria-label="Cerrar menú"
          >
            <X className="h-5 w-5 text-gray-500" />
          </button>
        </div>

        {/* Nav links */}
        <nav className="flex-1 px-4 pt-6 space-y-2 overflow-y-auto">
          {NAV_ITEMS.map((item) => {
            const active = isActive(item.path);
            return (
              <div key={item.path} className="relative">
                <Link
                  to={item.path}
                  onClick={() => setIsOpen(false)}
                  className={`px-4 py-3 text-sm font-medium transition-colors duration-200 block ${
                    active
                      ? "text-primary font-semibold"
                      : "text-gray-600 hover:text-primary"
                  }`}
                >
                  {item.name}
                  {active && (
                    <m.span
                      layoutId="nav-indicator-mobile"
                      className="absolute left-0 top-3 bottom-3 w-0.5 bg-primary rounded-full"
                      transition={{
                        type: "spring",
                        stiffness: 380,
                        damping: 30,
                      }}
                    />
                  )}
                </Link>
              </div>
            );
          })}
        </nav>

        {/* Drawer footer */}
        <div className="px-4 pb-6 pt-4 border-t border-gray-100 space-y-4">
          {/* <div className="flex items-center justify-between px-2">
            <span className="text-sm font-medium text-gray-600">Modo Oscuro</span>
            <button type="button"
              onClick={toggleDarkMode}
              className={`p-2 rounded-xl border transition-colors duration-200 ${
                isDark
                  ? "bg-gray-800 border-gray-700 text-yellow-400 hover:bg-gray-700"
                  : "bg-gray-100 border-gray-200 text-gray-600 hover:bg-gray-200"
              }`}
              aria-label="Cambiar tema"
            >
              {isDark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
          </div> */}

          {authLoading ? (
            <div
              className="h-10 w-full rounded-xl bg-gray-200/70 animate-pulse"
              aria-hidden="true"
            />
          ) : isAuthenticated ? (
            <UserMenuMobile onItemClick={() => setIsOpen(false)} />
          ) : (
            <Link
              to="/login"
              onClick={() => setIsOpen(false)}
              className="block w-full text-center bg-primary text-white py-2.5 rounded-xl text-sm font-semibold hover:bg-primary/90 active:scale-95 transition-all duration-150"
            >
              Iniciar sesión
            </Link>
          )}
        </div>
      </aside>
    </>
  );
}
