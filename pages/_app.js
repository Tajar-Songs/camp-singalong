import '../styles/globals.css'
import Head from 'next/head'
import Link from 'next/link'
import { useRouter } from 'next/router'
import { useState, useEffect, useRef } from 'react'
import { fetchUserRoleKeys, hasAnyRole } from '../lib/roles'
import { fetchMyPermissions, hasPermission } from '../lib/permissions'

const SUPABASE_URL = 'https://xjkboyiszwrclireyecd.supabase.co';
const SUPABASE_KEY = 'sb_publishable_E8eTKRrsLnSHEYMD2V2MhQ_S9XUSV5l';

export default function App({ Component, pageProps }) {
  const router = useRouter();
  const [user, setUser] = useState(null);
  const [userProfile, setUserProfile] = useState(null);
  const [userRoleKeys, setUserRoleKeys] = useState([]);
  const [myPermissions, setMyPermissions] = useState([]);
  const [checking, setChecking] = useState(true);
  const [navOpen, setNavOpen] = useState(false);
  const [adminMenuOpen, setAdminMenuOpen] = useState(false);
  // Shared page messages (see lib/notify.js). Drawn here, once, just below
  // the nav bar, so no page's message can end up hidden underneath it.
  const [notices, setNotices] = useState([]);

  useEffect(() => {
    const onNotify = (e) => {
      const notice = e.detail;
      // Keep at most 3 on screen; newest at the bottom.
      setNotices(prev => [...prev.slice(-2), notice]);
      // Errors stay longer than successes - they usually explain why
      // something didn't work, which takes longer to read.
      const ms = notice.type === 'error' ? 10000 : notice.type === 'info' ? 6000 : 4000;
      setTimeout(() => setNotices(prev => prev.filter(n => n.id !== notice.id)), ms);
    };
    window.addEventListener('app-notify', onNotify);
    return () => window.removeEventListener('app-notify', onNotify);
  }, []);
  const dismissNotice = (id) => setNotices(prev => prev.filter(n => n.id !== id));

  // The nav bar's real height. It grows when its links wrap onto two lines
  // (medium-width windows), so messages are placed from this measurement
  // rather than a fixed guess that the taller bar would cover.
  const navRef = useRef(null);
  const [navHeight, setNavHeight] = useState(48);

  // "We've moved" notice: shown once to people who arrive from an old
  // tajar.fun link (next.config.js adds ?moved=1 when it sends them here).
  // Unlike other messages it stays until closed, since it asks people to
  // do something (update bookmarks). The ?moved=1 is then removed from the
  // address, so refreshing or bookmarking the page doesn't show it again.
  const [showMovedNotice, setShowMovedNotice] = useState(false);
  useEffect(() => {
    if (!router.isReady || router.query.moved !== '1') return;
    setShowMovedNotice(true);
    const { moved, ...rest } = router.query;
    router.replace({ pathname: router.pathname, query: rest }, undefined, { shallow: true });
  }, [router.isReady, router.query.moved]);

  useEffect(() => {
    checkAuth();
    
    // Refresh token every 30 minutes
    const refreshInterval = setInterval(() => {
      refreshAccessToken();
    }, 30 * 60 * 1000);
    
    // Listen for login events from other components
    const handleAuthChange = () => {
      checkAuth();
    };
    window.addEventListener('auth-changed', handleAuthChange);
    
    return () => {
      clearInterval(refreshInterval);
      window.removeEventListener('auth-changed', handleAuthChange);
    };
  }, []);

  useEffect(() => {
    const el = navRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const update = () => setNavHeight(el.offsetHeight);
    update();
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => observer.disconnect();
  }, [checking]);

  // Close nav when route changes
  useEffect(() => {
    setNavOpen(false);
    setAdminMenuOpen(false);
  }, [router.pathname]);

  // Close admin menu when clicking outside
  useEffect(() => {
    const handleClickOutside = (e) => {
      if (adminMenuOpen && !e.target.closest('.admin-dropdown')) {
        setAdminMenuOpen(false);
      }
    };
    document.addEventListener('click', handleClickOutside);
    return () => document.removeEventListener('click', handleClickOutside);
  }, [adminMenuOpen]);

  const refreshAccessToken = async () => {
    const refreshToken = localStorage.getItem('supabase_refresh_token');
    if (!refreshToken) return false;
    try {
      const res = await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=refresh_token`, {
        method: 'POST',
        headers: { 'apikey': SUPABASE_KEY, 'Content-Type': 'application/json' },
        body: JSON.stringify({ refresh_token: refreshToken })
      });
      if (res.ok) {
        const data = await res.json();
        localStorage.setItem('supabase_access_token', data.access_token);
        localStorage.setItem('supabase_refresh_token', data.refresh_token);
        if (data.user) setUser(data.user);
        return true;
      }
    } catch (error) { 
      console.log('Token refresh failed:', error); 
    }
    return false;
  };

  const checkAuth = async () => {
    try {
      const token = localStorage.getItem('supabase_access_token');
      if (!token) {
        setChecking(false);
        return;
      }
      
      let res = await fetch(`${SUPABASE_URL}/auth/v1/user`, {
        headers: { 'apikey': SUPABASE_KEY, 'Authorization': `Bearer ${token}` }
      });
      
      if (res.status === 401) {
        const refreshed = await refreshAccessToken();
        if (refreshed) {
          res = await fetch(`${SUPABASE_URL}/auth/v1/user`, {
            headers: { 'apikey': SUPABASE_KEY, 'Authorization': `Bearer ${localStorage.getItem('supabase_access_token')}` }
          });
        }
      }
      
      if (res.ok) {
        const userData = await res.json();
        if (userData && userData.id) {
          setUser(userData);
          await loadUserProfile(userData.id);
        }
      }
    } catch (error) {
      console.log('Auth check failed:', error);
    }
    setChecking(false);
  };

  const loadUserProfile = async (userId) => {
    try {
      const token = localStorage.getItem('supabase_access_token');
      if (!token) return;
      
      const res = await fetch(`${SUPABASE_URL}/rest/v1/user_profiles?id=eq.${userId}`, {
        headers: { 'apikey': SUPABASE_KEY, 'Authorization': `Bearer ${token}` }
      });
      
      if (res.ok) {
        const data = await res.json();
        // Make sure data is an array before accessing
        if (Array.isArray(data) && data.length > 0) {
          setUserProfile(data[0]);
        }
      }
      const roleKeys = await fetchUserRoleKeys(userId, { 'apikey': SUPABASE_KEY, 'Authorization': `Bearer ${token}` });
      setUserRoleKeys(roleKeys);
      setMyPermissions(await fetchMyPermissions({ 'apikey': SUPABASE_KEY, 'Authorization': `Bearer ${token}` }));
    } catch (error) {
      console.error('Error loading profile:', error);
    }
  };

  const handleLogout = () => {
    localStorage.removeItem('supabase_access_token');
    localStorage.removeItem('supabase_refresh_token');
    setUser(null);
    setUserProfile(null);
    setUserRoleKeys([]);
    setMyPermissions([]);
    window.location.href = '/';
  };

  const isAdmin = hasAnyRole(userRoleKeys);
  const currentPath = router.pathname;

  // Navigation items - split into user and admin
  const userNavItems = [
    { href: '/', label: 'Sing Together', show: true },
    { href: '/songs', label: 'Songs', show: true },
    { href: '/insights', label: 'Tajar Tracks', show: !!user },
    { href: '/docs', label: 'Docs', show: true },
    { href: '/ideas', label: 'Feedback', show: true },
    { href: '/suggest', label: 'Suggest a Song', show: !!user },
    { href: '/profile', label: 'Profile', show: !!user },
  ];

  // canChange: whether this person can change anything on that page. Only
  // used when they've turned on "Hide things I can't change" (Profile) -
  // otherwise every admin page stays in the menu and opens view only.
  // Pages without a check here always show.
  const can = (key) => hasPermission(myPermissions, key);
  const adminNavItems = [
    { href: '/admin', label: 'Songs', canChange: can('songs.edit') },
    { href: '/suggestions', label: 'Song Suggestions', canChange: can('songs.review_suggestions') },
    { href: '/ideas', label: 'Feedback' },
    { href: '/tags', label: 'Tags', canChange: can('tags.manage') },
    { href: '/users', label: 'Users' },
    { href: '/settings', label: 'Settings', canChange: can('settings.song') || can('settings.health') || can('permissions.manage') },
    { href: '/insights-admin', label: 'Insights', canChange: can('insights.moderate') },
    { href: '/reported-content', label: 'Reported Content', canChange: can('feedback.reports.review') },
  ].filter(item => !(userProfile?.hide_view_only && item.canChange === false));

  const visibleUserItems = userNavItems.filter(item => item.show);
  const isOnAdminPage = adminNavItems.some(item => currentPath === item.href);

  // Styles
  const navStyle = {
    position: 'fixed',
    top: 0,
    left: 0,
    right: 0,
    zIndex: 9999,
    background: 'rgba(15, 23, 42, 0.95)',
    borderBottom: '1px solid #334155',
    backdropFilter: 'blur(8px)',
  };

  const navContainerStyle = {
    maxWidth: '1400px',
    margin: '0 auto',
    padding: '0.5rem 1rem',
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
  };

  const linkStyle = (isActive) => ({
    padding: '0.5rem 0.75rem',
    borderRadius: '0.375rem',
    fontSize: '0.875rem',
    color: isActive ? '#3B9B73' : '#94a3b8',
    background: isActive ? 'rgba(59, 155, 115, 0.12)' : 'transparent',
    textDecoration: 'none',
  });

  return (
    <>
      <Head>
        <meta name="robots" content="noindex, nofollow" />
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="true" />
        <link href="https://fonts.googleapis.com/css2?family=Gloria+Hallelujah&family=Atkinson+Hyperlegible:wght@400;700&display=swap" rel="stylesheet" />
        <link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/@tabler/icons-webfont@latest/dist/tabler-icons.min.css" />
      </Head>
      <script src="https://code.iconify.design/iconify-icon/2.1.0/iconify-icon.min.js" async></script>
      
      {/* Navigation bar - show when done checking */}
      {!checking && (
        <nav ref={navRef} style={navStyle}>
          <div style={navContainerStyle}>
            {/* Left: Logo/Brand - moonlight-treated since there's no real
                designed logo yet; this gives the wordmark more identity in
                the meantime. The music icon is from Streamline's Freehand
                set (CC BY 4.0, attribution below in the footer) via
                Iconify's web component - hand-drawn, used here because
                this is a persistent, once-per-page brand mark, not
                everyday UI (which stays outline/Tabler). */}
            <div style={{ display: 'flex', alignItems: 'center', gap: '1.5rem' }}>
              <Link
                href="/"
                style={{
                  display: 'flex', alignItems: 'center', gap: '0.4rem',
                  fontWeight: 'bold', fontSize: '1.1rem', textDecoration: 'none',
                  color: '#E2E8F5', padding: '0.25rem 0.6rem', borderRadius: '0.5rem',
                  background: 'rgba(226,232,245,0.08)', border: '1px solid rgba(226,232,245,0.35)',
                  boxShadow: '0 0 12px rgba(226,232,245,0.3)'
                }}
              >
                <iconify-icon icon="streamline-freehand:music-note-1" style={{ fontSize: '1.1rem', color: '#E2E8F5' }} aria-hidden="true"></iconify-icon>
                Tajar's Songbook
              </Link>
              
              {/* Desktop nav links */}
              <div className="nav-desktop" style={{ display: 'flex', gap: '0.25rem', alignItems: 'center' }}>
                {visibleUserItems.map(item => (
                  <Link key={item.href} href={item.href} style={linkStyle(currentPath === item.href)}>
                    {item.label}
                  </Link>
                ))}
                
                {/* Admin dropdown */}
                {isAdmin && (
                  <div className="admin-dropdown" style={{ position: 'relative', marginLeft: '0.5rem' }}>
                    <button
                      onClick={() => setAdminMenuOpen(!adminMenuOpen)}
                      style={{
                        ...linkStyle(isOnAdminPage),
                        background: isOnAdminPage ? '#7959A6' : 'transparent',
                        border: '1px solid #8F74B4',
                        cursor: 'pointer',
                        display: 'flex',
                        alignItems: 'center',
                        gap: '0.25rem',
                      }}
                    >
                      <i className="ti ti-settings" style={{ fontSize: '0.9rem' }} aria-hidden="true"></i> Admin {adminMenuOpen ? '▲' : '▼'}
                    </button>
                    
                    {adminMenuOpen && (
                      <div style={{
                        position: 'absolute',
                        top: '100%',
                        right: 0,
                        marginTop: '0.25rem',
                        background: '#1e293b',
                        border: '1px solid #334155',
                        borderRadius: '0.5rem',
                        padding: '0.5rem',
                        minWidth: '150px',
                        zIndex: 10000,
                        boxShadow: '0 4px 12px rgba(0,0,0,0.3)',
                      }}>
                        {adminNavItems.map(item => (
                          <Link 
                            key={item.href} 
                            href={item.href}
                            onClick={() => setAdminMenuOpen(false)}
                            style={{
                              display: 'block',
                              padding: '0.5rem 0.75rem',
                              color: currentPath === item.href ? '#8F74B4' : '#e2e8f0',
                              textDecoration: 'none',
                              borderRadius: '0.25rem',
                              fontSize: '0.875rem',
                              background: currentPath === item.href ? '#8F74B420' : 'transparent',
                            }}
                          >
                            {item.label}
                          </Link>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
            
            {/* Right: User info + Logout OR Login link */}
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
              {user ? (
                <>
                  <span className="nav-email" style={{ fontSize: '0.75rem', color: '#838C95' }}>
                    {userProfile?.display_name || user?.email || ''}
                  </span>
                  <button
                    onClick={handleLogout}
                    style={{
                      background: '#C35522',
                      color: 'white',
                      border: 'none',
                      padding: '0.375rem 0.75rem',
                      borderRadius: '0.375rem',
                      fontSize: '0.75rem',
                      cursor: 'pointer',
                      fontWeight: '500',
                    }}
                  >
                    Sign out
                  </button>
                </>
              ) : (
                <Link 
                  href="/?login=true" 
                  style={{
                    background: '#256B45',
                    color: 'white',
                    padding: '0.375rem 0.75rem',
                    borderRadius: '0.375rem',
                    fontSize: '0.75rem',
                    fontWeight: '500',
                    textDecoration: 'none',
                  }}
                >
                  Log in
                </Link>
              )}
              
              {/* Mobile menu button */}
              <button
                className="nav-mobile-btn"
                onClick={() => setNavOpen(!navOpen)}
                aria-label="Menu"
                style={{
                  display: 'none',
                  background: 'transparent',
                  border: '1px solid #334155',
                  color: '#94a3b8',
                  padding: '0.375rem 0.5rem',
                  borderRadius: '0.375rem',
                  cursor: 'pointer',
                  fontSize: '1rem',
                }}
              >
                <i className="ti ti-menu-2" aria-hidden="true"></i>
              </button>
            </div>
          </div>
          
          {/* Mobile dropdown */}
          {navOpen && (
            <div className="nav-mobile-menu" style={{
              display: 'none',
              borderTop: '1px solid #334155',
              padding: '0.5rem',
              flexDirection: 'column',
              gap: '0.25rem',
            }}>
              {visibleUserItems.map(item => (
                <Link key={item.href} href={item.href} style={{
                  ...linkStyle(currentPath === item.href),
                  padding: '0.75rem 1rem',
                }}>
                  {item.label}
                </Link>
              ))}
              
              {/* Admin section in mobile */}
              {isAdmin && (
                <>
                  <div style={{ 
                    borderTop: '1px solid #334155', 
                    marginTop: '0.5rem', 
                    paddingTop: '0.5rem',
                    marginBottom: '0.25rem',
                  }}>
                    <span style={{ 
                      fontSize: '0.7rem', 
                      color: '#8F74B4', 
                      textTransform: 'uppercase', 
                      fontWeight: 'bold',
                      padding: '0 1rem',
                    }}>
                      <i className="ti ti-settings" style={{ fontSize: '0.8rem' }} aria-hidden="true"></i> Admin
                    </span>
                  </div>
                  {adminNavItems.map(item => (
                    <Link key={item.href} href={item.href} style={{
                      ...linkStyle(currentPath === item.href),
                      padding: '0.75rem 1rem',
                      background: currentPath === item.href ? '#8F74B420' : 'transparent',
                    }}>
                      {item.label}
                    </Link>
                  ))}
                </>
              )}
            </div>
          )}
        </nav>
      )}
      
      {/* Add padding to body when nav is visible */}
      {/* Atkinson Hyperlegible as the site-wide default body font - every
          page inherits this unless it explicitly overrides (like Room's TV
          display, which has its own reasons to set it directly). Setting
          it once here means future pages don't need to repeat this. */}
      <div style={{ paddingTop: !checking ? '3rem' : 0, fontFamily: "'Atkinson Hyperlegible', sans-serif" }}>
        <Component {...pageProps} />
      </div>

      {/* Shared page messages - always just below the nav bar, above page
          content but under the nav's own dropdown. Each type has its own
          icon and label, never color alone (style guide: Accessibility). */}
      {(notices.length > 0 || showMovedNotice) && (
        <div
          className="app-notices"
          style={{
            position: 'fixed', top: !checking ? `${navHeight + 12}px` : '1rem', right: '1rem',
            zIndex: 9990, display: 'flex', flexDirection: 'column', gap: '0.5rem',
            width: 'min(26rem, calc(100vw - 2rem))', fontFamily: "'Atkinson Hyperlegible', sans-serif"
          }}
        >
          {showMovedNotice && (
            <div
              role="status"
              aria-live="polite"
              style={{
                display: 'flex', alignItems: 'flex-start', gap: '0.6rem',
                background: '#1e293b', color: '#fff', border: '1px solid #334155',
                borderLeft: '4px solid #6882B6', borderRadius: '0.5rem',
                padding: '0.75rem 0.85rem', fontSize: '0.875rem', lineHeight: 1.4,
                boxShadow: '0 6px 18px rgba(0,0,0,0.35)'
              }}
            >
              <i className="ti ti-home-move" style={{ color: '#6882B6', fontSize: '1.1rem', marginTop: '0.05rem' }} aria-hidden="true"></i>
              <span style={{ flex: 1 }}>
                <span style={{ position: 'absolute', width: 1, height: 1, overflow: 'hidden', clip: 'rect(0 0 0 0)' }}>Note: </span>
                Tajar's Songbook has moved to tajar.org. Please update your bookmarks. If you were logged in before, you'll need to log in once here.
              </span>
              <button
                onClick={() => setShowMovedNotice(false)}
                aria-label="Dismiss message"
                style={{ background: 'none', border: 'none', color: '#838C95', cursor: 'pointer', padding: 0, fontSize: '1rem' }}
              >
                <i className="ti ti-x" aria-hidden="true"></i>
              </button>
            </div>
          )}
          {notices.map(n => {
            const kind = {
              success: { icon: 'ti-circle-check', color: '#3B9B73', label: 'Done' },
              error:   { icon: 'ti-alert-triangle', color: '#D45D25', label: 'Problem' },
              info:    { icon: 'ti-info-circle', color: '#838C95', label: 'Note' }
            }[n.type] || { icon: 'ti-info-circle', color: '#838C95', label: 'Note' };
            return (
              <div
                key={n.id}
                role={n.type === 'error' ? 'alert' : 'status'}
                aria-live={n.type === 'error' ? 'assertive' : 'polite'}
                style={{
                  display: 'flex', alignItems: 'flex-start', gap: '0.6rem',
                  background: '#1e293b', color: '#fff', border: '1px solid #334155',
                  borderLeft: `4px solid ${kind.color}`, borderRadius: '0.5rem',
                  padding: '0.75rem 0.85rem', fontSize: '0.875rem', lineHeight: 1.4,
                  boxShadow: '0 6px 18px rgba(0,0,0,0.35)'
                }}
              >
                <i className={`ti ${kind.icon}`} style={{ color: kind.color, fontSize: '1.1rem', marginTop: '0.05rem' }} aria-hidden="true"></i>
                <span style={{ flex: 1 }}>
                  <span style={{ position: 'absolute', width: 1, height: 1, overflow: 'hidden', clip: 'rect(0 0 0 0)' }}>{kind.label}: </span>
                  {n.text}
                </span>
                <button
                  onClick={() => dismissNotice(n.id)}
                  aria-label="Dismiss message"
                  style={{ background: 'none', border: 'none', color: '#838C95', cursor: 'pointer', padding: 0, fontSize: '1rem' }}
                >
                  <i className="ti ti-x" aria-hidden="true"></i>
                </button>
              </div>
            );
          })}
        </div>
      )}
      
      <style jsx global>{`
        @media (max-width: 768px) {
          .nav-desktop { display: none !important; }
          .nav-mobile-btn { display: block !important; }
          .nav-mobile-menu { display: flex !important; }
          .nav-email { display: none !important; }
        }
      `}</style>
    </>
  );
}
