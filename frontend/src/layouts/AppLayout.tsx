import { Bell, Compass, LayoutDashboard, LogOut, PlusCircle, Search, ShieldAlert, UserCircle } from 'lucide-react';
import { Link, NavLink, Outlet, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';

export function AppLayout({ unreadCount }: { unreadCount: number }) {
  const { user, logout } = useAuth();
  const navigate = useNavigate();

  const handleLogout = async () => {
    await logout();
    navigate('/login');
  };

  const navLinkClass = ({ isActive }: { isActive: boolean }) =>
    `flex items-center gap-2 px-3 py-2 rounded-lg text-sm font-medium transition-colors ${
      isActive
        ? 'bg-[#EEF2FF] text-[#4338CA] font-semibold'
        : 'text-slate-600 hover:bg-[#EEF2FF]/60 hover:text-[#0F172A]'
    }`;

  return (
    <div className="min-h-screen flex flex-col bg-[#F8FAFC] text-[#0F172A]">
      <header className="sticky top-0 z-30 bg-white/95 backdrop-blur border-b border-slate-200">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <Link to="/dashboard" className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-[#4338CA] text-white flex items-center justify-center shadow-sm">
              <ShieldAlert className="w-5 h-5 text-[#10B981]" />
            </div>
            <div>
              <div className="font-bold text-base tracking-tight text-[#0F172A] leading-none">
                RailAware
              </div>
              <div className="text-[11px] text-slate-500 font-medium mt-0.5">
                Anticipate Risks. Travel Smarter.
              </div>
            </div>
          </Link>

          <nav className="hidden md:flex items-center gap-1">
            <NavLink to="/dashboard" className={navLinkClass}>
              <LayoutDashboard className="w-4 h-4" />
              Dashboard
            </NavLink>
            <NavLink to="/trains" className={navLinkClass}>
              <Search className="w-4 h-4" />
              Search Trains
            </NavLink>
            <NavLink to="/journeys/new" className={navLinkClass}>
              <PlusCircle className="w-4 h-4" />
              New Journey
            </NavLink>
            <NavLink to="/notifications" className={navLinkClass}>
              <Bell className="w-4 h-4" />
              Alerts
              {unreadCount > 0 && (
                <span className="ml-1 px-1.5 py-0.5 text-[11px] font-semibold rounded-full bg-red-600 text-white">
                  {unreadCount}
                </span>
              )}
            </NavLink>
            <NavLink to="/profile" className={navLinkClass}>
              <UserCircle className="w-4 h-4" />
              Profile
            </NavLink>
          </nav>

          <div className="flex items-center gap-3">
            {user && (
              <div className="hidden sm:block text-right">
                <div className="text-xs font-semibold text-[#0F172A]">{user.fullName}</div>
                <div className="text-[11px] text-slate-500">{user.e164Mobile}</div>
              </div>
            )}
            <button
              onClick={handleLogout}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-medium text-[#0F172A] hover:bg-[#EEF2FF] transition-colors"
            >
              <LogOut className="w-3.5 h-3.5" />
              Logout
            </button>
          </div>
        </div>

        {/* Mobile Nav Strip */}
        <div className="md:hidden flex items-center justify-around border-t border-slate-100 py-1.5 px-2 bg-white">
          <NavLink to="/dashboard" className={navLinkClass}>
            <LayoutDashboard className="w-4 h-4" />
            <span>Home</span>
          </NavLink>
          <NavLink to="/trains" className={navLinkClass}>
            <Search className="w-4 h-4" />
            <span>Search</span>
          </NavLink>
          <NavLink to="/journeys/new" className={navLinkClass}>
            <Compass className="w-4 h-4" />
            <span>Protect</span>
          </NavLink>
          <NavLink to="/notifications" className={navLinkClass}>
            <Bell className="w-4 h-4" />
            <span>Alerts{unreadCount > 0 ? ` (${unreadCount})` : ''}</span>
          </NavLink>
          <NavLink to="/profile" className={navLinkClass}>
            <UserCircle className="w-4 h-4" />
            <span>Profile</span>
          </NavLink>
        </div>
      </header>

      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-6">
        <Outlet />
      </main>
    </div>
  );
}
