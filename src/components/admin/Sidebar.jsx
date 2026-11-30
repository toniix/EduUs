import {
  Users,
  FileText,
  Home,
  ChevronLeft,
  ChevronRight,
  Tag,
  Calendar,
  ClipboardList,
  Globe,
  Sparkles,
  Megaphone,
} from "lucide-react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "../../contexts/AuthContext";
import { useTheme } from "../../contexts/ThemeContext";
import logo from "../../assets/logo_1.png";

const ALL_MENU_ITEMS = [
  { icon: <Home />, label: "Dashboard", value: "dashboard", adminOnly: false },
  { icon: <Users />, label: "Usuarios", value: "users", adminOnly: true },
  {
    icon: <FileText />,
    label: "Oportunidades",
    value: "content",
    adminOnly: false,
  },
  { icon: <Tag />, label: "Categorías", value: "categories", adminOnly: false },
  { icon: <Calendar />, label: "Eventos", value: "events", adminOnly: false },
  { icon: <Megaphone />, label: "Pop-ups", value: "popups", adminOnly: false },
  {
    icon: <ClipboardList />,
    label: "Inscripciones",
    value: "registrations",
    adminOnly: true,
  },
  {
    icon: <Sparkles />,
    label: "Proyectos",
    value: "projects",
    adminOnly: true,
  },
];

export default function Sidebar({
  activeTab,
  setActiveTab,
  isCollapsed,
  setIsCollapsed,
}) {
  const navigate = useNavigate();
  const { profile } = useAuth();
  const { isDark } = useTheme();

  const handleItemClick = (item) => {
    setActiveTab(item.value);
  };

  return (
    <aside
      className={`fixed left-0 h-screen shadow-xl transition-all duration-300 ${
        isCollapsed ? "w-25" : "w-64"
      } ${isDark ? "bg-gray-900 text-gray-200" : "bg-gray-100 text-gray-800"}`}
    >
      {/*  Header mejorado */}
      <header
        className={`flex items-center justify-between p-4 h-16 border-b ${
          isDark
            ? "bg-gray-900 border-gray-700"
            : "border-gray-200 bg-gradient-to-l from-gray-100 to-white"
        }`}
      >
        <div className="flex items-center space-x-3">
          <img
            src={logo}
            alt="EDU-US"
            className="h-8 w-8 rounded-full shadow"
            loading="lazy"
            width="32"
            height="32"
          />
          {!isCollapsed && (
            <div className="flex flex-col">
              {profile && (
                <span
                  className={`text-xs ${
                    isDark ? "text-gray-200" : "text-gray-700"
                  }`}
                >
                  Bienvenido,{" "}
                  <span className="font-semibold">{profile.full_name}</span>
                </span>
              )}
            </div>
          )}
        </div>
        <button
          type="button"
          onClick={() => setIsCollapsed((prev) => !prev)}
          className={`p-2 rounded-lg hover:bg-${
            isDark ? "gray-800" : "gray-100"
          } transition-colors`}
        >
          {isCollapsed ? (
            <ChevronRight className="h-5 w-5 text-gray-600" />
          ) : (
            <ChevronLeft className="h-5 w-5 text-gray-600" />
          )}
        </button>
      </header>

      {/* Menú principal */}
      <nav className="p-4 space-y-2">
        {ALL_MENU_ITEMS.filter(
          (item) =>
            !item.adminOnly || profile?.role?.toLowerCase() === "admin",
        ).map((item) => (
          <div key={item.value}>
            <button
              type="button"
              onClick={() => handleItemClick(item)}
              className={`w-full flex items-center ${
                isCollapsed ? "justify-center" : "justify-between"
              } px-4 py-3 rounded-xl transition-all duration-300 ${
                activeTab.startsWith(item.value)
                  ? "bg-primary text-white shadow-md hover:shadow-lg"
                  : `hover:${
                      isDark ? "bg-gray-800" : "bg-gray-50"
                    } text-gray-700 hover:text-primary`
              } ${isDark ? "text-secondary-light" : "text-gray-700"}`}
            >
              <div className="flex items-center">
                <span
                  className={`h-5 w-5 ${
                    activeTab.startsWith(item.value) ? "transform rotate-6" : ""
                  }`}
                >
                  {item.icon}
                </span>
                {!isCollapsed && (
                  <span className="ml-3 font-medium">{item.label}</span>
                )}
              </div>
            </button>
          </div>
        ))}
      </nav>

      {/* Acciones de navegación y logout */}
      <div
        className={`absolute bottom-0 left-0 right-0 p-4 border-t ${isDark ? "border-gray-700" : "border-gray-200"}`}
      >
        {!isCollapsed && (
          <p className="text-[10px] font-bold text-gray-400 uppercase tracking-widest mb-3 ml-2">
            Sitio Público
          </p>
        )}
        <div className="space-y-1">
          {/* Ir a Home */}
          <button
            type="button"
            onClick={() => navigate("/")}
            className={`w-full flex items-center ${
              isCollapsed ? "justify-center" : "justify-start"
            } px-4 py-2.5 rounded-xl text-xs font-medium transition-all duration-300 ${
              isDark
                ? "hover:bg-gray-800 text-gray-400"
                : "hover:bg-gray-50 text-gray-600"
            } hover:text-primary`}
          >
            <Globe className="h-4 w-4" />
            {!isCollapsed && <span className="ml-3">Inicio (Landing)</span>}
          </button>

          {/* Ir a Proyectos/Eventos */}
          <button
            type="button"
            onClick={() => navigate("/edutracker?tab=events")}
            className={`w-full flex items-center ${
              isCollapsed ? "justify-center" : "justify-start"
            } px-4 py-2.5 rounded-xl text-xs font-medium transition-all duration-300 ${
              isDark
                ? "hover:bg-gray-800 text-gray-400"
                : "hover:bg-gray-50 text-gray-600"
            } hover:text-primary`}
          >
            <Sparkles className="h-4 w-4" />
            {!isCollapsed && <span className="ml-3">Eventos</span>}
          </button>

          {/* Ir a Edutracker */}
          <button
            type="button"
            onClick={() => navigate("/edutracker")}
            className={`w-full flex items-center ${
              isCollapsed ? "justify-center" : "justify-start"
            } px-4 py-2.5 rounded-xl text-xs font-medium transition-all duration-300 ${
              isDark
                ? "hover:bg-gray-800 text-gray-400"
                : "hover:bg-gray-50 text-gray-600"
            } hover:text-primary mb-4`}
          >
            <Home className="h-4 w-4" />
            {!isCollapsed && <span className="ml-3">Edutracker</span>}
          </button>
        </div>
      </div>
    </aside>
  );
}
