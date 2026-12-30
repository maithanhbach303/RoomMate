import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  Building2,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Heart,
  Home,
  Loader2,
  LogOut,
  MapPin,
  Menu,
  MessageCircle,
  Plus,
  Search,
  Send,
  ShieldCheck,
  SlidersHorizontal,
  UserRound,
  X
} from 'lucide-react';
import ListingCard from './components/ListingCard';
import BookAppointmentModal from './components/appointments/BookAppointmentModal';
import NotificationBell from './components/notifications/NotificationBell';
import EmailVerificationBadge from './components/auth/EmailVerificationBadge';
import EmailVerificationModal from './components/auth/EmailVerificationModal';
import RegisterForm from './components/auth/RegisterForm';
import { useSocket } from './hooks/useSocket';
import { apiCall, getToken, setToken } from './lib/api';
import { DISTRICTS_BY_PROVINCE, PROPERTY_TYPES } from './lib/constants';
import CreateListingPage from './pages/CreateListingPage';
import LandlordAppointmentsPage from './pages/LandlordAppointmentsPage';
import LandlordListingsPage from './pages/LandlordListingsPage';
import ListingDetailPage from './pages/ListingDetailPage';
import MessagesPage from './pages/MessagesPage';
import NotificationsPage from './pages/NotificationsPage';
import RoommateConnectionsPage from './pages/RoommateConnectionsPage';
import RoommateFinderPage from './pages/RoommateFinderPage';
import RoommateGroupDetailPage from './pages/RoommateGroupDetailPage';
import RoommateGroupsPage from './pages/RoommateGroupsPage';
import RoommateMatchesPage from './pages/RoommateMatchesPage';
import RoommateProfileDetailPage from './pages/RoommateProfileDetailPage';
import RoommateProfileFormPage from './pages/RoommateProfileFormPage';
import RoommateRequestsPage from './pages/RoommateRequestsPage';
import TenantAppointmentsPage from './pages/TenantAppointmentsPage';

const HOME_DISTRICTS = ['Tất cả khu vực', ...(DISTRICTS_BY_PROVINCE['TP. Hồ Chí Minh'] || [])];

function parseRoute(pathname) {
  const clean = (pathname || '/').replace(/\/+$/, '') || '/';
  if (clean === '/') return { name: 'home' };
  if (clean === '/landlord/create-listing') return { name: 'create-listing' };
  if (clean === '/landlord/listings') return { name: 'landlord-listings' };
  if (clean === '/landlord/appointments') return { name: 'landlord-appointments' };
  if (clean === '/appointments') return { name: 'appointments' };
  if (clean === '/notifications') return { name: 'notifications' };
  if (clean === '/messages') return { name: 'messages' };
  if (clean === '/roommate-finder') return { name: 'roommate-finder' };
  if (clean === '/roommate-finder/create-profile') return { name: 'roommate-create-profile' };
  if (clean === '/roommate-finder/matches') return { name: 'roommate-matches' };
  if (clean === '/roommate-finder/requests') return { name: 'roommate-requests' };
  if (clean === '/roommate-finder/connections') return { name: 'roommate-connections' };
  if (clean === '/roommate-groups') return { name: 'roommate-groups' };
  if (clean === '/how') return { name: 'how' };
  if (clean === '/safety') return { name: 'safety' };

  const roommateProfileMatch = clean.match(/^\/roommate-finder\/profile\/([^/]+)$/);
  if (roommateProfileMatch) return { name: 'roommate-profile-detail', id: roommateProfileMatch[1] };

  const roommateGroupMatch = clean.match(/^\/roommate-groups\/([^/]+)$/);
  if (roommateGroupMatch) return { name: 'roommate-group-detail', id: roommateGroupMatch[1] };

  const editMatch = clean.match(/^\/landlord\/listings\/([^/]+)\/edit$/);
  if (editMatch) return { name: 'edit-listing', id: editMatch[1] };

  const detailMatch = clean.match(/^\/listings\/([^/]+)$/);
  if (detailMatch) return { name: 'detail', id: detailMatch[1] };

  return { name: 'home' };
}

function App() {
  const [pathname, setPathname] = useState(() => window.location.pathname);
  const [search, setSearch] = useState(() => window.location.search);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  // Auth & user
  const [user, setUser] = useState(null);
  const [authChecked, setAuthChecked] = useState(false);
  const [modal, setModal] = useState(''); // 'login' | 'register' | 'profile' | 'chat' | ''
  const [pendingRouteAfterAuth, setPendingRouteAfterAuth] = useState('');
  const [authForm, setAuthForm] = useState({ name: '', email: '', password: '' });
  const [profile, setProfile] = useState({
    name: '',
    phone: '',
    gender: '',
    occupation: '',
    bio: '',
    habits: ''
  });
  const [busy, setBusy] = useState(false);
  const [emailModalOpen, setEmailModalOpen] = useState(false);
  const [emailModalReason, setEmailModalReason] = useState('');
  const [bookingListing, setBookingListing] = useState(null);

  // Home discovery state (real Supabase data, NO hardcoded demo fallback)
  const [items, setItems] = useState([]);
  const [listLoading, setListLoading] = useState(true);
  const [listError, setListError] = useState('');
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [pages, setPages] = useState(1);

  const [query, setQuery] = useState('');
  const [appliedQuery, setAppliedQuery] = useState('');
  const [district, setDistrict] = useState('Tất cả khu vực');
  const [propertyType, setPropertyType] = useState('Tất cả');
  const [budget, setBudget] = useState('all');
  const [gender, setGender] = useState('Tất cả');
  const [sort, setSort] = useState('newest');

  // Favorites
  const [favoriteIds, setFavoriteIds] = useState(new Set());

  // Quick chat modal
  const [chatTarget, setChatTarget] = useState(null);
  const [messages, setMessages] = useState([]);
  const [messageText, setMessageText] = useState('');

  // Single shared Socket.IO connection for the logged-in user
  const {
    socket,
    status: socketStatus,
    connected: socketConnected,
    reconnectCount
  } = useSocket(user);

  // Toast notifications
  const [toast, setToast] = useState(null); // { text, type: 'success' | 'error' }

  const notify = useCallback((text, type = 'success') => {
    setToast({ text, type });
    window.clearTimeout(window.__rmToastTimer);
    window.__rmToastTimer = window.setTimeout(() => setToast(null), 3600);
  }, []);

  const navigate = useCallback(path => {
    setMobileMenuOpen(false);
    const [nextPathname, rawQuery = ''] = String(path || '/').split('?');
    const nextSearch = rawQuery ? `?${rawQuery}` : '';
    const full = `${nextPathname || '/'}${nextSearch}`;
    if (`${window.location.pathname}${window.location.search}` !== full) {
      window.history.pushState({}, '', full);
    }
    setPathname(nextPathname || '/');
    setSearch(nextSearch);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  useEffect(() => {
    const onPop = () => {
      setPathname(window.location.pathname);
      setSearch(window.location.search);
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  // Load current user if token exists
  useEffect(() => {
    if (!getToken()) {
      setAuthChecked(true);
      return;
    }
    apiCall('/auth/me')
      .then(data => setUser(data.user))
      .catch(() => {
        setToken('');
        setUser(null);
      })
      .finally(() => setAuthChecked(true));
  }, []);

  // Load favorites for logged-in user
  useEffect(() => {
    if (!user) {
      setFavoriteIds(new Set());
      return;
    }
    apiCall('/favorites')
      .then(data => setFavoriteIds(new Set(data.listing_ids || [])))
      .catch(() => {});
  }, [user]);

  // Fetch public ACTIVE listings from backend API
  const loadListings = useCallback(async () => {
    setListLoading(true);
    setListError('');
    try {
      const params = new URLSearchParams({
        page: String(page),
        limit: '12',
        sort
      });
      if (appliedQuery.trim()) params.set('q', appliedQuery.trim());
      if (district && district !== 'Tất cả khu vực') params.set('district', district);
      if (propertyType && propertyType !== 'Tất cả') params.set('property_type', propertyType);
      if (gender && gender !== 'Tất cả') params.set('gender', gender);
      if (budget === 'under2') params.set('maxPrice', '2000000');
      if (budget === '2to3') {
        params.set('minPrice', '2000000');
        params.set('maxPrice', '3000000');
      }
      if (budget === '3to5') {
        params.set('minPrice', '3000000');
        params.set('maxPrice', '5000000');
      }
      if (budget === 'over5') params.set('minPrice', '5000000');

      const data = await apiCall(`/listings?${params.toString()}`);
      setItems(data.items || []);
      setTotal(data.total || 0);
      setPages(data.pages || 1);
    } catch (err) {
      setItems([]);
      setListError(err.message || 'Không thể tải danh sách phòng trọ.');
    } finally {
      setListLoading(false);
    }
  }, [page, sort, appliedQuery, district, propertyType, gender, budget]);

  const route = parseRoute(pathname);

  // Refresh home feed whenever returning to home or filters change
  useEffect(() => {
    if (route.name === 'home') {
      loadListings();
    }
  }, [route.name, loadListings]);

  function openLoginModal(nextPath = '') {
    setPendingRouteAfterAuth(nextPath);
    setModal('login');
  }

  function openEmailVerification(reason = '') {
    if (!user) {
      openLoginModal();
      return;
    }
    setEmailModalReason(reason);
    setEmailModalOpen(true);
  }

  function handleRegisterSuccess(data) {
    setToken(data.token);
    setUser(data.user);
    setModal('');
    notify('Đăng ký và xác minh email thành công!', 'success');
    if (pendingRouteAfterAuth) {
      const target = pendingRouteAfterAuth;
      setPendingRouteAfterAuth('');
      navigate(target);
    }
  }

  function handleEmailVerified(info) {
    setUser(prev =>
      prev
        ? {
            ...prev,
            email_verified: true,
            email_verified_at: info.email_verified_at
          }
        : prev
    );
    setProfile(prev => ({
      ...prev,
      email_verified: true,
      email_verified_at: info.email_verified_at
    }));
    setEmailModalReason('');
    notify('Xác minh email thành công!', 'success');
  }

  async function submitAuth(e) {
    e.preventDefault();
    setBusy(true);
    try {
      const data = await apiCall(`/auth/${modal}`, {
        method: 'POST',
        body: JSON.stringify(authForm)
      });
      setToken(data.token);
      setUser(data.user);
      setAuthForm({ name: '', email: '', password: '' });
      setModal('');
      notify('Chào mừng bạn đến với RoomMate!', 'success');
      if (pendingRouteAfterAuth) {
        const target = pendingRouteAfterAuth;
        setPendingRouteAfterAuth('');
        navigate(target);
      }
    } catch (err) {
      notify(err.message || 'Không thể xác thực tài khoản.', 'error');
    } finally {
      setBusy(false);
    }
  }

  async function openProfile() {
    if (!user) {
      openLoginModal();
      return;
    }
    try {
      const data = await apiCall('/profile/me');
      setProfile({ ...data.profile, name: data.profile?.name || user.name || '' });
    } catch {
      setProfile({ name: user.name || '', phone: '', gender: '', occupation: '', bio: '', habits: '' });
    }
    setModal('profile');
  }

  async function saveProfile(e) {
    e.preventDefault();
    setBusy(true);
    try {
      await apiCall('/profile/me', {
        method: 'PUT',
        body: JSON.stringify(profile)
      });
      setUser(prev => ({ ...prev, name: profile.name || prev.name }));
      setModal('');
      notify('Đã cập nhật hồ sơ thành công.', 'success');
    } catch (err) {
      notify(err.message || 'Không thể lưu hồ sơ.', 'error');
    } finally {
      setBusy(false);
    }
  }

  async function handleToggleFavorite(item) {
    if (!user) {
      openLoginModal();
      notify('Vui lòng đăng nhập để lưu tin yêu thích.', 'error');
      return;
    }
    const alreadySaved = favoriteIds.has(item.id);
    try {
      if (alreadySaved) {
        await apiCall(`/favorites/${item.id}`, { method: 'DELETE' });
        setFavoriteIds(prev => {
          const next = new Set(prev);
          next.delete(item.id);
          return next;
        });
        notify('Đã bỏ lưu tin yêu thích.', 'success');
      } else {
        await apiCall(`/favorites/${item.id}`, { method: 'POST' });
        setFavoriteIds(prev => new Set(prev).add(item.id));
        notify('Đã lưu tin vào danh sách yêu thích!', 'success');
      }
    } catch (err) {
      notify(err.message || 'Không thể cập nhật yêu thích.', 'error');
    }
  }

  async function handleOpenChat(item) {
    if (!user) {
      openLoginModal(`/messages?partner=${item.landlord_id || item.user_id}`);
      return;
    }
    const ownerId = item.landlord_id || item.user_id;
    if (ownerId === user.id) {
      notify('Đây là tin đăng của bạn.', 'error');
      return;
    }
    navigate(`/messages?partner=${ownerId}`);
  }

  async function handleSendMessage(e) {
    e.preventDefault();
    if (!messageText.trim() || !chatTarget) return;
    try {
      const body = messageText.trim();
      const data = await apiCall('/messages', {
        method: 'POST',
        body: JSON.stringify({ receiver_id: chatTarget.user_id, body })
      });
      setMessages(prev => [...prev, data.message]);
      setMessageText('');
    } catch (err) {
      notify(err.message || 'Không thể gửi tin nhắn.', 'error');
    }
  }

  function handleBookAppointment(item) {
    if (!user) {
      openLoginModal(`/listings/${item.id}`);
      notify('Vui lòng đăng nhập để đặt lịch xem phòng.', 'error');
      return;
    }
    const ownerId = item.landlord_id || item.user_id;
    if (ownerId === user.id) {
      notify('Bạn không thể đặt lịch xem phòng của chính mình.', 'error');
      return;
    }
    setBookingListing(item);
  }

  function handleLogout() {
    setToken('');
    setUser(null);
    setFavoriteIds(new Set());
    if (
      route.name === 'create-listing' ||
      route.name === 'edit-listing' ||
      route.name === 'landlord-listings' ||
      route.name === 'landlord-appointments' ||
      route.name === 'appointments' ||
      route.name === 'notifications' ||
      route.name === 'messages' ||
      route.name === 'roommate-create-profile' ||
      route.name === 'roommate-requests' ||
      route.name === 'roommate-connections' ||
      route.name === 'roommate-groups' ||
      route.name === 'roommate-group-detail'
    ) {
      navigate('/');
    }
    notify('Bạn đã đăng xuất.', 'success');
  }

  function handleSearchSubmit(e) {
    e?.preventDefault();
    setAppliedQuery(query);
    setPage(1);
    document.getElementById('listings')?.scrollIntoView({ behavior: 'smooth' });
  }

  return (
    <div className="min-h-screen bg-[#f7f8f6] text-slate-800">
      {/* Header */}
      <header className="sticky top-0 z-30 border-b border-slate-200/70 bg-white/95 backdrop-blur">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-3 px-4 py-3.5 sm:px-5 sm:py-4">
          <button
            type="button"
            onClick={() => navigate('/')}
            className="flex shrink-0 items-center gap-2"
          >
            <span className="grid h-9 w-9 place-items-center rounded-xl bg-brand-600 text-white">
              <Home size={19} />
            </span>
            <span className="text-xl font-extrabold tracking-tight">
              room<span className="text-brand-600">mate.</span>
            </span>
          </button>

          {/* Desktop nav */}
          <nav className="hidden items-center gap-6 text-sm font-semibold text-slate-600 md:flex">
            <button
              type="button"
              onClick={() => navigate('/')}
              className={`hover:text-brand-600 ${route.name === 'home' ? 'text-brand-700 font-bold' : ''}`}
            >
              Khám phá
            </button>
            <button
              type="button"
              onClick={() => navigate('/roommate-finder')}
              className={`hover:text-brand-600 ${
                route.name?.startsWith('roommate-') ? 'text-brand-700 font-bold' : ''
              }`}
            >
              Tìm bạn ở cùng
            </button>
            {user && (
              <>
                <button
                  type="button"
                  onClick={() => navigate('/landlord/listings')}
                  className={`flex items-center gap-1.5 hover:text-brand-600 ${
                    route.name === 'landlord-listings' ? 'text-brand-700 font-bold' : ''
                  }`}
                >
                  <Building2 size={15} /> Quản lý tin
                </button>
                <button
                  type="button"
                  onClick={() => navigate('/appointments')}
                  className={`hover:text-brand-600 ${
                    route.name === 'appointments' ? 'text-brand-700 font-bold' : ''
                  }`}
                >
                  Lịch hẹn
                </button>
                <button
                  type="button"
                  onClick={() => navigate('/messages')}
                  className={`flex items-center gap-1.5 hover:text-brand-600 ${
                    route.name === 'messages' ? 'text-brand-700 font-bold' : ''
                  }`}
                >
                  <MessageCircle size={15} /> Tin nhắn
                </button>
              </>
            )}
            <button
              type="button"
              onClick={() => navigate('/how')}
              className={`hover:text-brand-600 ${route.name === 'how' ? 'text-brand-700 font-bold' : ''}`}
            >
              Cách hoạt động
            </button>
            <button
              type="button"
              onClick={() => navigate('/safety')}
              className={`hover:text-brand-600 ${route.name === 'safety' ? 'text-brand-700 font-bold' : ''}`}
            >
              An toàn
            </button>
          </nav>

          {/* Right actions */}
          <div className="flex items-center gap-2">
            {user ? (
              <>
                <NotificationBell
                  user={user}
                  socket={socket}
                  onNavigate={navigate}
                  onNotify={notify}
                />
                <button
                  type="button"
                  onClick={openProfile}
                  className="hidden items-center gap-2 rounded-full border border-slate-200 px-3 py-2 text-sm font-semibold hover:bg-slate-50 sm:flex"
                >
                  <UserRound size={16} />
                  <span className="max-w-[110px] truncate">{user.name}</span>
                </button>
                <button
                  type="button"
                  className="hidden rounded-xl p-2 text-slate-500 hover:bg-slate-100 sm:block"
                  title="Đăng xuất"
                  onClick={handleLogout}
                >
                  <LogOut size={18} />
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={() => openLoginModal()}
                className="rounded-xl px-3.5 py-2 text-sm font-bold text-slate-700 hover:bg-slate-100"
              >
                Đăng nhập
              </button>
            )}

            <button
              type="button"
              onClick={() =>
                user
                  ? navigate('/landlord/create-listing')
                  : openLoginModal('/landlord/create-listing')
              }
              className="flex items-center gap-1.5 rounded-xl bg-brand-600 px-3.5 py-2.5 text-sm font-bold text-white shadow-sm hover:bg-brand-700 sm:px-4"
            >
              <Plus size={17} />
              <span className="hidden sm:inline">Đăng tin</span>
            </button>

            <button
              type="button"
              onClick={() => setMobileMenuOpen(o => !o)}
              className="grid h-10 w-10 place-items-center rounded-xl border border-slate-200 text-slate-600 md:hidden"
              aria-label="Mở menu"
            >
              {mobileMenuOpen ? <X size={19} /> : <Menu size={19} />}
            </button>
          </div>
        </div>

        {/* Mobile menu */}
        {mobileMenuOpen && (
          <div className="border-t border-slate-100 bg-white px-4 py-3 md:hidden">
            <div className="flex flex-col gap-1 text-sm font-semibold">
              <button
                type="button"
                onClick={() => navigate('/')}
                className="rounded-xl px-3 py-2.5 text-left hover:bg-slate-50"
              >
                Khám phá phòng trọ
              </button>
              <button
                type="button"
                onClick={() => navigate('/roommate-finder')}
                className="rounded-xl px-3 py-2.5 text-left hover:bg-slate-50"
              >
                Tìm bạn ở cùng
              </button>
              {user && (
                <>
                  <button
                    type="button"
                    onClick={() => navigate('/landlord/listings')}
                    className="rounded-xl px-3 py-2.5 text-left hover:bg-slate-50"
                  >
                    Quản lý tin đăng
                  </button>
                  <button
                    type="button"
                    onClick={() => navigate('/landlord/create-listing')}
                    className="rounded-xl px-3 py-2.5 text-left hover:bg-slate-50"
                  >
                    Đăng tin cho thuê
                  </button>
                  <button
                    type="button"
                    onClick={() => navigate('/landlord/appointments')}
                    className="rounded-xl px-3 py-2.5 text-left hover:bg-slate-50"
                  >
                    Quản lý lịch xem phòng
                  </button>
                  <button
                    type="button"
                    onClick={() => navigate('/appointments')}
                    className="rounded-xl px-3 py-2.5 text-left hover:bg-slate-50"
                  >
                    Lịch hẹn của tôi
                  </button>
                  <button
                    type="button"
                    onClick={() => navigate('/notifications')}
                    className="rounded-xl px-3 py-2.5 text-left hover:bg-slate-50"
                  >
                    Thông báo
                  </button>
                  <button
                    type="button"
                    onClick={() => navigate('/messages')}
                    className="rounded-xl px-3 py-2.5 text-left hover:bg-slate-50"
                  >
                    Tin nhắn
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMobileMenuOpen(false);
                      openProfile();
                    }}
                    className="rounded-xl px-3 py-2.5 text-left hover:bg-slate-50"
                  >
                    Hồ sơ cá nhân ({user.name})
                  </button>
                </>
              )}
              <button
                type="button"
                onClick={() => navigate('/how')}
                className="rounded-xl px-3 py-2.5 text-left hover:bg-slate-50"
              >
                Cách hoạt động
              </button>
              <button
                type="button"
                onClick={() => navigate('/safety')}
                className="rounded-xl px-3 py-2.5 text-left hover:bg-slate-50"
              >
                An toàn
              </button>
              {user && (
                <button
                  type="button"
                  onClick={handleLogout}
                  className="mt-1 rounded-xl px-3 py-2.5 text-left text-rose-600 hover:bg-rose-50"
                >
                  Đăng xuất
                </button>
              )}
            </div>
          </div>
        )}
      </header>

      {/* Main Content */}
      <main className="mx-auto max-w-7xl px-4 pb-20 sm:px-5">
        {!authChecked && (route.name === 'create-listing' || route.name === 'edit-listing' || route.name === 'landlord-listings' || route.name === 'landlord-appointments' || route.name === 'appointments' || route.name === 'notifications' || route.name === 'messages') ? (
          <div className="flex flex-col items-center justify-center py-28 text-slate-500">
            <Loader2 size={28} className="animate-spin text-brand-600" />
          </div>
        ) : route.name === 'create-listing' ? (
          <CreateListingPage
            user={user}
            onRequireLogin={() => openLoginModal('/landlord/create-listing')}
            onRequireEmailVerification={openEmailVerification}
            onNavigate={navigate}
            onNotify={notify}
          />
        ) : route.name === 'edit-listing' ? (
          <CreateListingPage
            listingId={route.id}
            user={user}
            onRequireLogin={() => openLoginModal(`/landlord/listings/${route.id}/edit`)}
            onRequireEmailVerification={openEmailVerification}
            onNavigate={navigate}
            onNotify={notify}
          />
        ) : route.name === 'landlord-listings' ? (
          <LandlordListingsPage
            user={user}
            onRequireLogin={() => openLoginModal('/landlord/listings')}
            onNavigate={navigate}
            onNotify={notify}
          />
        ) : route.name === 'landlord-appointments' ? (
          <LandlordAppointmentsPage
            user={user}
            socket={socket}
            onRequireLogin={() => openLoginModal('/landlord/appointments')}
            onNavigate={navigate}
            onNotify={notify}
          />
        ) : route.name === 'appointments' ? (
          <TenantAppointmentsPage
            user={user}
            socket={socket}
            onRequireLogin={() => openLoginModal('/appointments')}
            onNavigate={navigate}
            onNotify={notify}
          />
        ) : route.name === 'notifications' ? (
          <NotificationsPage
            user={user}
            socket={socket}
            onRequireLogin={() => openLoginModal('/notifications')}
            onNavigate={navigate}
            onNotify={notify}
          />
        ) : route.name === 'roommate-finder' ? (
          <RoommateFinderPage
            user={user}
            onNavigate={navigate}
            onRequireAuth={() => openLoginModal('/roommate-finder')}
            onNotify={notify}
          />
        ) : route.name === 'roommate-create-profile' ? (
          <RoommateProfileFormPage
            user={user}
            onNavigate={navigate}
            onRequireAuth={() => openLoginModal('/roommate-finder/create-profile')}
            onNotify={notify}
          />
        ) : route.name === 'roommate-profile-detail' ? (
          <RoommateProfileDetailPage
            profileId={route.id}
            user={user}
            onNavigate={navigate}
            onRequireAuth={() => openLoginModal(`/roommate-finder/profile/${route.id}`)}
            onNotify={notify}
          />
        ) : route.name === 'roommate-matches' ? (
          <RoommateMatchesPage
            user={user}
            onNavigate={navigate}
            onRequireAuth={() => openLoginModal('/roommate-finder/matches')}
            onNotify={notify}
          />
        ) : route.name === 'roommate-requests' ? (
          <RoommateRequestsPage
            user={user}
            onNavigate={navigate}
            onRequireAuth={() => openLoginModal('/roommate-finder/requests')}
            onNotify={notify}
          />
        ) : route.name === 'roommate-connections' ? (
          <RoommateConnectionsPage
            user={user}
            onNavigate={navigate}
            onRequireAuth={() => openLoginModal('/roommate-finder/connections')}
            onNotify={notify}
          />
        ) : route.name === 'roommate-groups' ? (
          <RoommateGroupsPage
            user={user}
            onNavigate={navigate}
            onRequireAuth={() => openLoginModal('/roommate-groups')}
            onNotify={notify}
          />
        ) : route.name === 'roommate-group-detail' ? (
          <RoommateGroupDetailPage
            groupId={route.id}
            user={user}
            onNavigate={navigate}
            onNotify={notify}
            onBookViewing={handleBookAppointment}
          />
        ) : route.name === 'detail' ? (
          <ListingDetailPage
            listingId={route.id}
            user={user}
            isFavorite={favoriteIds.has(route.id)}
            onToggleFavorite={handleToggleFavorite}
            onOpenChat={handleOpenChat}
            onBookAppointment={handleBookAppointment}
            onRequireLogin={() => openLoginModal(`/listings/${route.id}`)}
            onNotify={notify}
            onNavigate={navigate}
          />
        ) : route.name === 'messages' ? (
          <MessagesPage
            user={user}
            socket={socket}
            connected={socketConnected}
            connectionStatus={socketStatus}
            reconnectCount={reconnectCount}
            initialPartnerId={new URLSearchParams(search).get('partner')}
            onClearInitialPartner={() => {
              if (window.location.search) {
                window.history.replaceState({}, '', '/messages');
                setSearch('');
              }
            }}
            onRequireLogin={() => openLoginModal('/messages')}
            onRequireEmailVerification={openEmailVerification}
            onNotify={notify}
          />
        ) : route.name === 'how' || route.name === 'safety' ? (
          <section className="mx-auto max-w-3xl py-20">
            <p className="font-bold uppercase tracking-widest text-brand-600">RoomMate</p>
            <h1 className="mt-3 text-4xl font-black">
              {route.name === 'how' ? 'Cách RoomMate hoạt động' : 'An toàn khi tìm phòng trọ'}
            </h1>
            <p className="mt-5 leading-8 text-slate-600">
              {route.name === 'how'
                ? 'Tạo một tài khoản duy nhất để vừa tìm phòng trọ, tìm bạn ở ghép, vừa đăng tin cho thuê phòng. Trao đổi trực tiếp qua tin nhắn trong RoomMate và gặp mặt kiểm tra phòng trước khi ký hợp đồng.'
                : 'Không chuyển tiền đặt cọc khi chưa xác minh chủ trọ và địa điểm thực tế. Kiểm tra hợp đồng thuê rõ ràng các khoản điện, nước, internet và tiền cọc. Không chia sẻ mật khẩu, mã OTP hoặc thông tin tài chính nhạy cảm.'}
            </p>
            <button
              type="button"
              onClick={() => navigate('/')}
              className="mt-8 rounded-xl bg-brand-600 px-5 py-3 font-bold text-white hover:bg-brand-700"
            >
              Quay lại khám phá
            </button>
          </section>
        ) : (
          <>
            {/* Hero section */}
            <section className="relative mt-7 overflow-hidden rounded-[30px] bg-[#102d22] px-6 py-12 text-white sm:px-7 md:px-14 md:py-16">
              <div className="absolute -right-20 -top-32 h-96 w-96 rounded-full bg-brand-500/20 blur-3xl" />
              <div className="relative max-w-2xl">
                <div className="mb-5 inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/10 px-3 py-1.5 text-xs font-semibold text-emerald-100">
                  <span className="h-2 w-2 rounded-full bg-emerald-400" />
                  Kết nối đúng người, tìm đúng nhà
                </div>
                <h1 className="text-4xl font-black leading-[1.12] tracking-tight md:text-6xl">
                  Ở cùng người hợp,
                  <br />
                  <span className="text-emerald-300">nhà thành tổ ấm.</span>
                </h1>
                <p className="mt-5 max-w-lg text-base leading-7 text-slate-300">
                  Tìm phòng trọ, căn hộ cho thuê hoặc bạn ở ghép phù hợp ngân sách và khu vực của bạn. Chủ trọ đăng tin nhanh chóng, quản lý dễ dàng.
                </p>
                <div className="mt-8 flex flex-wrap gap-3">
                  <a
                    href="#listings"
                    className="inline-flex items-center gap-2 rounded-xl bg-brand-500 px-5 py-3 font-bold text-white hover:bg-brand-600"
                  >
                    Khám phá tin đăng <ArrowRight size={17} />
                  </a>
                  <button
                    type="button"
                    onClick={() =>
                      user
                        ? navigate('/landlord/create-listing')
                        : openLoginModal('/landlord/create-listing')
                    }
                    className="rounded-xl border border-white/20 px-5 py-3 font-bold text-white hover:bg-white/10"
                  >
                    Đăng tin cho thuê
                  </button>
                </div>
              </div>
              <div className="absolute bottom-0 right-8 hidden h-[90%] w-[37%] items-end justify-center md:flex">
                <div className="relative h-[82%] w-full max-w-sm rounded-t-[45%] border border-white/10 bg-gradient-to-br from-emerald-300/20 to-white/5 p-4">
                  <div className="absolute inset-x-8 bottom-0 h-4/5 rounded-t-[48%] bg-gradient-to-b from-emerald-200/30 to-transparent" />
                  <div className="absolute bottom-9 left-1/2 -translate-x-1/2 rounded-2xl border border-white/20 bg-white/10 p-4 text-center backdrop-blur">
                    <div className="mx-auto mb-2 grid h-12 w-12 place-items-center rounded-full bg-emerald-200 text-brand-700">
                      <Heart fill="currentColor" />
                    </div>
                    <p className="text-sm font-bold">Tìm thấy nơi ở phù hợp</p>
                    <p className="mt-1 text-xs text-emerald-100">Cùng khu vực · Đúng ngân sách</p>
                  </div>
                </div>
              </div>
            </section>

            {/* Search bar */}
            <form
              onSubmit={handleSearchSubmit}
              className="relative z-10 mx-auto -mt-7 max-w-5xl rounded-2xl border border-slate-200 bg-white p-3 shadow-xl shadow-slate-900/5 md:p-4"
            >
              <div className="grid gap-3 md:grid-cols-[1.5fr_1fr_1fr_auto]">
                <label className="flex items-center gap-3 rounded-xl bg-slate-50 px-4 py-3">
                  <Search className="shrink-0 text-brand-600" size={19} />
                  <input
                    value={query}
                    onChange={e => setQuery(e.target.value)}
                    placeholder="Tìm theo từ khóa, đường, khu vực..."
                    className="w-full bg-transparent text-sm outline-none placeholder:text-slate-400"
                  />
                </label>
                <label className="flex items-center gap-2 rounded-xl bg-slate-50 px-3 py-3">
                  <MapPin size={18} className="shrink-0 text-brand-600" />
                  <select
                    value={district}
                    onChange={e => {
                      setDistrict(e.target.value);
                      setPage(1);
                    }}
                    className="w-full bg-transparent text-sm outline-none"
                  >
                    {HOME_DISTRICTS.map(x => (
                      <option key={x}>{x}</option>
                    ))}
                  </select>
                </label>
                <label className="flex items-center gap-2 rounded-xl bg-slate-50 px-3 py-3">
                  <SlidersHorizontal size={17} className="shrink-0 text-brand-600" />
                  <select
                    value={budget}
                    onChange={e => {
                      setBudget(e.target.value);
                      setPage(1);
                    }}
                    className="w-full bg-transparent text-sm outline-none"
                  >
                    <option value="all">Mọi mức giá</option>
                    <option value="under2">Dưới 2 triệu</option>
                    <option value="2to3">2–3 triệu</option>
                    <option value="3to5">3–5 triệu</option>
                    <option value="over5">Trên 5 triệu</option>
                  </select>
                </label>
                <button
                  type="submit"
                  className="rounded-xl bg-brand-600 px-6 py-3 text-sm font-bold text-white hover:bg-brand-700"
                >
                  Tìm kiếm
                </button>
              </div>
            </form>

            {/* Listings grid */}
            <section id="listings" className="pt-16">
              <div className="flex flex-wrap items-end justify-between gap-4">
                <div>
                  <p className="text-sm font-bold uppercase tracking-[.16em] text-brand-600">
                    Cơ hội kết nối
                  </p>
                  <h2 className="mt-2 text-3xl font-extrabold tracking-tight">
                    Phòng trọ & căn hộ đang cho thuê
                  </h2>
                  <p className="mt-1.5 text-sm text-slate-500">
                    {listLoading
                      ? 'Đang tải dữ liệu...'
                      : `Hiển thị ${items.length} / ${total} tin đang hoạt động`}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <select
                    value={propertyType}
                    onChange={e => {
                      setPropertyType(e.target.value);
                      setPage(1);
                    }}
                    className="rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm font-semibold outline-none focus:border-brand-500"
                  >
                    <option value="Tất cả">Tất cả loại hình</option>
                    {PROPERTY_TYPES.map(t => (
                      <option key={t} value={t}>
                        {t}
                      </option>
                    ))}
                  </select>
                  <select
                    value={gender}
                    onChange={e => {
                      setGender(e.target.value);
                      setPage(1);
                    }}
                    className="rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm font-semibold outline-none focus:border-brand-500"
                  >
                    <option value="Tất cả">Mọi giới tính</option>
                    <option value="Nam">Nam</option>
                    <option value="Nữ">Nữ</option>
                  </select>
                  <select
                    value={sort}
                    onChange={e => {
                      setSort(e.target.value);
                      setPage(1);
                    }}
                    className="rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm font-semibold outline-none focus:border-brand-500"
                  >
                    <option value="newest">Mới nhất</option>
                    <option value="price_asc">Giá thấp → cao</option>
                    <option value="price_desc">Giá cao → thấp</option>
                    <option value="views">Xem nhiều nhất</option>
                  </select>
                </div>
              </div>

              {listLoading ? (
                <div className="mt-7 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
                  {[0, 1, 2, 3, 4, 5].map(i => (
                    <div
                      key={i}
                      className="overflow-hidden rounded-2xl border border-slate-200 bg-white"
                    >
                      <div className="h-52 animate-pulse bg-slate-200/70" />
                      <div className="space-y-3 p-5">
                        <div className="h-3 w-1/3 animate-pulse rounded bg-slate-200" />
                        <div className="h-5 w-4/5 animate-pulse rounded bg-slate-200" />
                        <div className="h-6 w-2/5 animate-pulse rounded bg-slate-200" />
                      </div>
                    </div>
                  ))}
                </div>
              ) : listError ? (
                <div className="mt-7 rounded-2xl border border-rose-200 bg-rose-50 py-12 text-center">
                  <AlertCircle className="mx-auto text-rose-500" size={32} />
                  <p className="mt-3 font-bold text-rose-800">{listError}</p>
                  <button
                    type="button"
                    onClick={loadListings}
                    className="mt-4 rounded-xl bg-rose-600 px-5 py-2 text-sm font-bold text-white hover:bg-rose-700"
                  >
                    Thử lại
                  </button>
                </div>
              ) : items.length === 0 ? (
                <div className="mt-7 rounded-2xl border border-dashed border-slate-300 bg-white py-16 text-center">
                  <Search className="mx-auto text-slate-300" size={32} />
                  <p className="mt-3 font-bold text-slate-800">Chưa tìm thấy tin đăng phù hợp</p>
                  <p className="mt-1 text-sm text-slate-500">
                    Thử thay đổi bộ lọc hoặc trở thành chủ trọ đầu tiên đăng phòng ở khu vực này.
                  </p>
                  <div className="mt-5 flex flex-wrap justify-center gap-2">
                    {(appliedQuery || district !== 'Tất cả khu vực' || propertyType !== 'Tất cả' || budget !== 'all' || gender !== 'Tất cả') && (
                      <button
                        type="button"
                        onClick={() => {
                          setQuery('');
                          setAppliedQuery('');
                          setDistrict('Tất cả khu vực');
                          setPropertyType('Tất cả');
                          setBudget('all');
                          setGender('Tất cả');
                          setPage(1);
                        }}
                        className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-bold text-slate-700 hover:bg-slate-50"
                      >
                        Xóa bộ lọc
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() =>
                        user
                          ? navigate('/landlord/create-listing')
                          : openLoginModal('/landlord/create-listing')
                      }
                      className="rounded-xl bg-brand-600 px-4 py-2 text-sm font-bold text-white hover:bg-brand-700"
                    >
                      Đăng tin ngay
                    </button>
                  </div>
                </div>
              ) : (
                <>
                  <div className="mt-7 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
                    {items.map((item, i) => (
                      <ListingCard
                        key={item.id}
                        item={item}
                        index={i}
                        isFavorite={favoriteIds.has(item.id)}
                        onToggleFavorite={handleToggleFavorite}
                        onViewDetail={selected => navigate(`/listings/${selected.id}`)}
                      />
                    ))}
                  </div>

                  {pages > 1 && (
                    <div className="mt-8 flex items-center justify-center gap-3">
                      <button
                        type="button"
                        disabled={page <= 1}
                        onClick={() => setPage(p => Math.max(1, p - 1))}
                        className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-40"
                      >
                        <ChevronLeft size={16} /> Trang trước
                      </button>
                      <span className="text-sm font-semibold text-slate-600">
                        {page} / {pages}
                      </span>
                      <button
                        type="button"
                        disabled={page >= pages}
                        onClick={() => setPage(p => Math.min(pages, p + 1))}
                        className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-40"
                      >
                        Trang sau <ChevronRight size={16} />
                      </button>
                    </div>
                  )}
                </>
              )}
            </section>

            {/* Value propositions */}
            <section className="mt-20 grid gap-5 rounded-3xl bg-[#eaf5ee] p-8 md:grid-cols-3 md:p-10">
              <div>
                <div className="grid h-11 w-11 place-items-center rounded-xl bg-white text-brand-700">
                  <Search />
                </div>
                <h3 className="mt-4 text-lg font-extrabold">Tìm đúng nhu cầu</h3>
                <p className="mt-2 text-sm leading-6 text-slate-600">
                  Lọc linh hoạt theo khu vực, loại hình phòng, ngân sách và nội thất.
                </p>
              </div>
              <div>
                <div className="grid h-11 w-11 place-items-center rounded-xl bg-white text-brand-700">
                  <Building2 />
                </div>
                <h3 className="mt-4 text-lg font-extrabold">Quản lý tin dễ dàng</h3>
                <p className="mt-2 text-sm leading-6 text-slate-600">
                  Chủ trọ đăng tin theo từng bước, tải nhiều ảnh, ẩn/hiện và đánh dấu đã cho thuê.
                </p>
              </div>
              <div>
                <div className="grid h-11 w-11 place-items-center rounded-xl bg-white text-brand-700">
                  <ShieldCheck />
                </div>
                <h3 className="mt-4 text-lg font-extrabold">Kết nối an tâm</h3>
                <p className="mt-2 text-sm leading-6 text-slate-600">
                  Nhắn tin trực tiếp trong RoomMate và chủ động kiểm tra thông tin trước khi đặt cọc.
                </p>
              </div>
            </section>
          </>
        )}
      </main>

      {/* Footer */}
      <footer className="border-t border-slate-200 bg-white">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4 px-5 py-8">
          <div>
            <div className="text-lg font-extrabold">
              room<span className="text-brand-600">mate.</span>
            </div>
            <p className="mt-1 text-xs text-slate-500">
              Tìm người hợp, sẻ chia không gian sống.
            </p>
          </div>
          <p className="text-xs text-slate-400">© 2026 RoomMate.</p>
        </div>
      </footer>

      {/* Toast notification */}
      {toast && (
        <div
          className={`fixed bottom-5 left-1/2 z-50 flex max-w-[92vw] -translate-x-1/2 items-center gap-2 rounded-xl px-5 py-3 text-sm font-semibold text-white shadow-xl ${
            toast.type === 'error' ? 'bg-rose-700' : 'bg-slate-900'
          }`}
        >
          {toast.type === 'error' ? (
            <AlertCircle size={17} className="shrink-0 text-rose-200" />
          ) : (
            <CheckCircle2 size={17} className="shrink-0 text-emerald-300" />
          )}
          <span>{toast.text}</span>
        </div>
      )}

      {/* Auth / Profile / Quick Chat Modals */}
      {modal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-sm"
          onMouseDown={e => {
            if (e.target === e.currentTarget) setModal('');
          }}
        >
          <div className="max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-3xl bg-white p-6 shadow-2xl md:p-8">
            <div className="mb-6 flex items-start justify-between gap-3">
              <div>
                <p className="text-xs font-extrabold uppercase tracking-widest text-brand-600">
                  RoomMate
                </p>
                <h2 className="mt-1 text-2xl font-black">
                  {modal === 'login'
                    ? 'Chào mừng trở lại'
                    : modal === 'register'
                      ? 'Tạo tài khoản'
                      : modal === 'profile'
                        ? 'Hồ sơ của tôi'
                        : `Trò chuyện với ${chatTarget?.owner_name || ''}`}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setModal('')}
                className="rounded-full p-2 hover:bg-slate-100"
                aria-label="Đóng"
              >
                <X size={20} />
              </button>
            </div>

            {modal === 'login' && (
              <form onSubmit={submitAuth} className="space-y-4">
                <Field label="Email">
                  <input
                    required
                    type="email"
                    value={authForm.email}
                    onChange={e => setAuthForm({ ...authForm, email: e.target.value })}
                    placeholder="you@example.com"
                    className="input"
                  />
                </Field>
                <Field label="Mật khẩu">
                  <input
                    required
                    minLength="8"
                    type="password"
                    value={authForm.password}
                    onChange={e => setAuthForm({ ...authForm, password: e.target.value })}
                    placeholder="Ít nhất 8 ký tự"
                    className="input"
                  />
                </Field>
                <button
                  disabled={busy}
                  className="w-full rounded-xl bg-brand-600 py-3 font-bold text-white hover:bg-brand-700 disabled:opacity-50"
                >
                  {busy ? 'Đang xử lý...' : 'Đăng nhập'}
                </button>
                <p className="text-center text-sm text-slate-500">
                  Chưa có tài khoản?{' '}
                  <button
                    type="button"
                    onClick={() => setModal('register')}
                    className="font-bold text-brand-700"
                  >
                    Đăng ký
                  </button>
                </p>
              </form>
            )}

            {modal === 'register' && (
              <RegisterForm
                onSuccess={handleRegisterSuccess}
                onSwitchToLogin={() => setModal('login')}
              />
            )}

            {modal === 'profile' && (
              <form onSubmit={saveProfile} className="space-y-4">
                {/* Email verification section */}
                <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="text-xs font-bold uppercase tracking-wider text-slate-400">
                        Email tài khoản
                      </p>
                      <div className="mt-1 flex flex-wrap items-center gap-2">
                        <span className="text-sm font-extrabold text-slate-900">
                          {user?.email || profile.email || '—'}
                        </span>
                        <EmailVerificationBadge
                          status={Boolean(user?.email_verified || profile.email_verified)}
                          size="xs"
                        />
                      </div>
                    </div>
                    {!user?.email_verified && !profile.email_verified && (
                      <button
                        type="button"
                        onClick={() =>
                          openEmailVerification(
                            'Xác minh email để đăng tin công khai và bắt đầu cuộc trò chuyện mới.'
                          )
                        }
                        className="rounded-xl border border-brand-200 bg-white px-3.5 py-2 text-xs font-bold text-brand-700 hover:bg-brand-50"
                      >
                        Xác minh ngay
                      </button>
                    )}
                  </div>
                </div>

                {[
                  ['name', 'Họ và tên'],
                  ['phone', 'Số điện thoại'],
                  ['occupation', 'Nghề nghiệp'],
                  ['gender', 'Giới tính'],
                  ['habits', 'Thói quen sinh hoạt']
                ].map(([k, l]) => (
                  <Field key={k} label={l}>
                    <input
                      value={profile[k] || ''}
                      onChange={e => setProfile({ ...profile, [k]: e.target.value })}
                      className="input"
                    />
                  </Field>
                ))}
                <Field label="Giới thiệu bản thân">
                  <textarea
                    rows="3"
                    value={profile.bio || ''}
                    onChange={e => setProfile({ ...profile, bio: e.target.value })}
                    className="input"
                  />
                </Field>
                <button
                  disabled={busy}
                  className="w-full rounded-xl bg-brand-600 py-3 font-bold text-white hover:bg-brand-700 disabled:opacity-50"
                >
                  {busy ? 'Đang lưu...' : 'Lưu hồ sơ'}
                </button>
              </form>
            )}

            {modal === 'chat' && chatTarget && (
              <div>
                {chatTarget.title && (
                  <p className="mb-3 rounded-xl bg-emerald-50 px-3.5 py-2 text-xs font-semibold text-brand-800">
                    Về tin đăng: {chatTarget.title}
                  </p>
                )}
                <p className="mb-3 text-xs text-slate-500">
                  Không gửi mật khẩu, mã OTP hoặc thông tin tài chính nhạy cảm.
                </p>
                <div className="mb-4 flex max-h-72 min-h-[140px] flex-col gap-2 overflow-y-auto rounded-xl bg-slate-50 p-3">
                  {messages.map((m, i) => (
                    <div
                      key={m.id || i}
                      className={`max-w-[85%] rounded-2xl px-3.5 py-2 text-sm ${
                        m.sender_id === user?.id
                          ? 'ml-auto bg-brand-600 text-white'
                          : 'bg-white text-slate-700 shadow-sm'
                      }`}
                    >
                      {m.body}
                    </div>
                  ))}
                  {!messages.length && (
                    <p className="m-auto text-sm text-slate-400">
                      Hãy gửi lời chào để bắt đầu cuộc trò chuyện.
                    </p>
                  )}
                </div>
                <form onSubmit={handleSendMessage} className="flex gap-2">
                  <input
                    value={messageText}
                    onChange={e => setMessageText(e.target.value)}
                    maxLength={2000}
                    className="input"
                    placeholder="Nhập tin nhắn..."
                  />
                  <button
                    type="submit"
                    className="rounded-xl bg-brand-600 px-4 text-white hover:bg-brand-700"
                  >
                    <Send size={18} />
                  </button>
                </form>
                <button
                  type="button"
                  onClick={() => {
                    setModal('');
                    navigate('/messages');
                  }}
                  className="mt-3 text-xs font-bold text-brand-700 hover:underline"
                >
                  Mở hộp thư đầy đủ →
                </button>
              </div>
            )}
          </div>
        </div>
      )}
      {/* Book Viewing Appointment Modal */}
      <BookAppointmentModal
        open={Boolean(bookingListing)}
        listing={bookingListing}
        onClose={() => setBookingListing(null)}
        onBooked={() => {
          notify('Đã gửi yêu cầu đặt lịch xem phòng!', 'success');
          navigate('/appointments');
        }}
      />

      {/* Email Verification Modal (for existing accounts & policy prompts) */}
      <EmailVerificationModal
        open={emailModalOpen}
        user={user}
        reason={emailModalReason}
        onClose={() => {
          setEmailModalOpen(false);
          setEmailModalReason('');
        }}
        onVerified={handleEmailVerified}
      />
    </div>
  );
}

function Field({ label, children, wide }) {
  return (
    <label className={`${wide ? 'sm:col-span-2' : ''} block`}>
      <span className="mb-1.5 block text-sm font-bold text-slate-700">{label}</span>
      {children}
    </label>
  );
}

export default App;
