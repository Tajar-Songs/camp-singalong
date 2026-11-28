import { useState, useEffect } from 'react';
import { useRouter } from 'next/router';
import Link from 'next/link';
import HomePins from '../lib/homePins';

const SUPABASE_URL = 'https://xjkboyiszwrclireyecd.supabase.co';
const SUPABASE_KEY = 'sb_publishable_E8eTKRrsLnSHEYMD2V2MhQ_S9XUSV5l';

// Small safety-net fallback, used only if the configurable word list hasn't
// loaded yet (e.g. someone clicks Start Room before the fetch completes) -
// the real list lives in option_lists (list_key='room_code_words') and is
// editable from Settings > Manage Option Lists.
const FALLBACK_ROOM_CODE_WORDS = ['SUNSHINE', 'CAMPFIRE', 'MOUNTAIN', 'RIVER', 'FOREST', 'HARMONY'];

const generateRoomCode = (words) => {
  const list = words && words.length > 0 ? words : FALLBACK_ROOM_CODE_WORDS;
  const word = list[Math.floor(Math.random() * list.length)];
  const number = Math.floor(Math.random() * 90) + 10;
  return word + number;
};

export default function Home() {
  const router = useRouter();

  // Auth state
  const [user, setUser] = useState(null);
  const [userProfile, setUserProfile] = useState(null);
  const [showAuthModal, setShowAuthModal] = useState(false);
  const [authMode, setAuthMode] = useState('login'); // 'login', 'signup', 'magic'
  const [authEmail, setAuthEmail] = useState('');
  const [authPassword, setAuthPassword] = useState('');
  const [authDisplayName, setAuthDisplayName] = useState('');
  const [authError, setAuthError] = useState('');
  const [authLoading, setAuthLoading] = useState(false);
  const [authMessage, setAuthMessage] = useState('');

  // Room create/join
  const [roomCodeInput, setRoomCodeInput] = useState('');
  const [roomLoading, setRoomLoading] = useState(false);

  // Dashboard data
  const [totalSongCount, setTotalSongCount] = useState(null);
  const [roomCodeWords, setRoomCodeWords] = useState([]);
  // "My Songs" is a coming-soon placeholder for now, not a real personal
  // insights page yet - see the Ideas board.

  const [isDark, setIsDark] = useState(false);

  const getAuthHeaders = (includeContentType = true) => {
    const token = localStorage.getItem('supabase_access_token') || SUPABASE_KEY;
    const headers = { 'apikey': SUPABASE_KEY, 'Authorization': `Bearer ${token}` };
    if (includeContentType) headers['Content-Type'] = 'application/json';
    return headers;
  };

  useEffect(() => {
    const darkModeQuery = window.matchMedia('(prefers-color-scheme: dark)');
    setIsDark(darkModeQuery.matches);
    const handler = (e) => setIsDark(e.matches);
    darkModeQuery.addEventListener('change', handler);
    return () => darkModeQuery.removeEventListener('change', handler);
  }, []);

  // Check for login query param to open auth modal (nav's "Log in" link uses this)
  useEffect(() => {
    if (router.query.login === 'true') {
      setShowAuthModal(true);
      router.replace('/', undefined, { shallow: true });
    }
  }, [router.query.login]);

  useEffect(() => { checkAuthSession(); }, []);
  useEffect(() => { loadTotalSongCount(); }, []);
  useEffect(() => { loadRoomCodeWords(); }, []);

  // ---------- Auth ----------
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
        return true;
      }
    } catch (error) { console.log('Token refresh failed'); }
    return false;
  };

  const checkAuthSession = async () => {
    try {
      const token = localStorage.getItem('supabase_access_token');
      if (!token) return;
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
        setUser(userData);
        loadUserProfile(userData.id);
      }
    } catch (error) { console.log('No existing session'); }
  };

  const loadUserProfile = async (userId) => {
    try {
      const res = await fetch(`${SUPABASE_URL}/rest/v1/user_profiles?id=eq.${userId}`, { headers: getAuthHeaders(false) });
      const data = await res.json();
      if (Array.isArray(data) && data.length > 0) setUserProfile(data[0]);
    } catch (error) { console.error('Error loading profile:', error); }
  };

  const handleSignUp = async () => {
    setAuthLoading(true);
    setAuthError('');
    try {
      // Supabase's REST API reads the return address only from the
      // redirect_to query parameter (options.emailRedirectTo is the
      // supabase-js library's shape and is ignored here). Without it,
      // Supabase sends people back to the page they asked from.
      const redirectUrl = typeof window !== 'undefined' ? `${window.location.origin}/auth/callback` : 'https://tajar.org/auth/callback';
      const res = await fetch(`${SUPABASE_URL}/auth/v1/signup?redirect_to=${encodeURIComponent(redirectUrl)}`, {
        method: 'POST',
        headers: { 'apikey': SUPABASE_KEY, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: authEmail,
          password: authPassword,
          data: { display_name: authDisplayName || authEmail }
        })
      });
      const data = await res.json();
      if (data.error) throw new Error(data.error.message || data.error_description);
      setAuthMessage('Check your email to confirm your account!');
      setAuthMode('login');
    } catch (error) { setAuthError(error.message); }
    setAuthLoading(false);
  };

  const handleLogin = async () => {
    setAuthLoading(true);
    setAuthError('');
    try {
      const res = await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=password`, {
        method: 'POST',
        headers: { 'apikey': SUPABASE_KEY, 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: authEmail, password: authPassword })
      });
      const data = await res.json();
      if (data.error) throw new Error(data.error.message || data.error_description);
      localStorage.setItem('supabase_access_token', data.access_token);
      localStorage.setItem('supabase_refresh_token', data.refresh_token);
      setUser(data.user);
      loadUserProfile(data.user.id);
      setShowAuthModal(false);
      resetAuthForm();
      window.dispatchEvent(new Event('auth-changed'));
    } catch (error) { setAuthError(error.message); }
    setAuthLoading(false);
  };

  const handleMagicLink = async () => {
    setAuthLoading(true);
    setAuthError('');
    try {
      // See handleSignUp: the return address must go in redirect_to.
      const redirectUrl = typeof window !== 'undefined' ? `${window.location.origin}/auth/callback` : 'https://tajar.org/auth/callback';
      const res = await fetch(`${SUPABASE_URL}/auth/v1/magiclink?redirect_to=${encodeURIComponent(redirectUrl)}`, {
        method: 'POST',
        headers: { 'apikey': SUPABASE_KEY, 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: authEmail })
      });
      const data = await res.json();
      if (data.error) throw new Error(data.error.message || data.error_description);
      setAuthMessage('Check your email for the magic link!');
    } catch (error) { setAuthError(error.message); }
    setAuthLoading(false);
  };

  const resetAuthForm = () => {
    setAuthEmail('');
    setAuthPassword('');
    setAuthDisplayName('');
    setAuthError('');
    setAuthMessage('');
  };

  // ---------- Room create/join ----------
  const createRoom = async () => {
    const code = generateRoomCode(roomCodeWords);
    setRoomLoading(true);
    try {
      const response = await fetch(`${SUPABASE_URL}/rest/v1/rooms`, {
        method: 'POST',
        headers: { ...getAuthHeaders(), 'Prefer': 'return=minimal' },
        body: JSON.stringify({ id: code, current_song: null, sung_songs: [] })
      });
      if (response.ok) router.push(`/room/${code}`);
    } catch (error) { console.error('Error creating room:', error); }
    setRoomLoading(false);
  };

  const joinRoom = async () => {
    const code = roomCodeInput.toUpperCase().trim();
    if (!code) return;
    setRoomLoading(true);
    try {
      const response = await fetch(`${SUPABASE_URL}/rest/v1/rooms?id=eq.${code}&select=*`, { headers: getAuthHeaders(false) });
      const data = await response.json();
      if (data && data.length > 0) router.push(`/room/${code}`);
      else alert('Room not found!');
    } catch (error) { console.error('Error joining room:', error); alert('Error joining room'); }
    setRoomLoading(false);
  };

  // ---------- Dashboard data ----------
  const loadTotalSongCount = async () => {
    try {
      const res = await fetch(`${SUPABASE_URL}/rest/v1/songs?select=id`, {
        headers: { ...getAuthHeaders(false), 'Prefer': 'count=exact', 'Range': '0-0' }
      });
      const range = res.headers.get('content-range'); // e.g. "0-0/612"
      const total = range ? parseInt(range.split('/')[1], 10) : null;
      setTotalSongCount(Number.isFinite(total) ? total : null);
    } catch (error) { console.error('Error loading song count:', error); }
  };

  const loadRoomCodeWords = async () => {
    try {
      const res = await fetch(`${SUPABASE_URL}/rest/v1/option_lists?list_key=eq.room_code_words&select=label`, { headers: getAuthHeaders(false) });
      const data = await res.json();
      if (Array.isArray(data) && data.length > 0) {
        setRoomCodeWords(data.map(d => d.label));
      }
    } catch (error) { console.error('Error loading room code words:', error); }
  };

  // ---------- Styling helpers ----------
  // flex column + h-full so cards in the same grid row stretch to match
  // height, and buttons can be pushed to a consistent position at the
  // bottom via mt-auto regardless of how much body text precedes them -
  // otherwise a shorter description leaves its button sitting higher than
  // a neighboring card's, even though the cards themselves are the same height.
  const card = `rounded-2xl p-6 border transition-colors h-full flex flex-col ${isDark ? 'bg-slate-900 border-[#838C95]/25' : 'bg-white border-[#318160]/15'}`;
  const cardTitle = `text-lg font-black mb-2 ${isDark ? 'text-white' : 'text-slate-900'}`;
  const cardBody = `text-sm mb-4 ${isDark ? 'text-[#838C95]' : 'text-[#838C95]'}`;
  const primaryBtn = 'w-full bg-[#256B45] hover:bg-[#2f8058] text-white py-3 rounded-xl font-bold transition-all active:scale-[0.98] disabled:opacity-50';
  const secondaryBtn = `w-full py-3 rounded-xl font-bold transition-all border ${isDark ? 'bg-white/5 border-[#838C95]/30 text-white hover:bg-slate-800' : 'border-[#318160]/30 text-slate-900 hover:bg-[#318160]/5'}`;
  // "My Songs" is genuinely personal content (someone's own favorites/known/
  // want-to-learn), not a platform-wide feature, so per the style guide's
  // ownership-tier system it leads blue rather than the platform-default
  // green every other card on this page uses.
  const personalCardTitle = `text-lg font-black mb-2 ${isDark ? 'text-white' : 'text-[#3a4a6b]'}`;
  const personalBtn = `w-full py-3 rounded-xl font-bold transition-all border ${isDark ? 'bg-[#6882B6]/8 border-[#6882B6]/40 text-[#6882B6] hover:bg-[#6882B6]/15' : 'border-[#5371AC]/40 text-[#5371AC] hover:bg-[#5371AC]/10'}`;
  // "Communities" is a placeholder for the not-yet-built Communities tier,
  // which leads purple - a real, concrete early use of that tier color,
  // even while the feature itself is still just a disabled placeholder.
  const communityCardTitle = `text-lg font-black mb-2 ${isDark ? 'text-white' : 'text-[#4a3a5c]'}`;
  const communityBtn = `w-full py-3 rounded-xl font-bold transition-all border ${isDark ? 'bg-[#8F74B4]/8 border-[#8F74B4]/40 text-[#8F74B4]' : 'border-[#7959A6]/40 text-[#7959A6]'}`;

  return (
    <div className={`min-h-screen p-4 sm:p-8 transition-colors duration-500 ${isDark ? 'bg-slate-950' : 'bg-[#318160]/5'}`}>
      {/* Auth Modal */}
      {showAuthModal && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
          <div className={`rounded-2xl p-6 w-full max-w-sm ${isDark ? 'bg-slate-900' : 'bg-white'}`}>
            <div className="flex justify-between items-center mb-4">
              <h2 className={`text-xl font-bold ${isDark ? 'text-white' : 'text-gray-900'}`}>
                {authMode === 'signup' ? 'Create Account' : authMode === 'magic' ? 'Magic Link' : 'Sign In'}
              </h2>
              <button onClick={() => { setShowAuthModal(false); resetAuthForm(); }} className="text-[#838C95] hover:text-[#6E7881] text-2xl">&times;</button>
            </div>

            {authError && <div className="bg-[#C35522]/10 text-[#D45D25] p-3 rounded-lg mb-4 text-sm">{authError}</div>}
            {authMessage && <div className="bg-[#318160]/10 text-[#318160] p-3 rounded-lg mb-4 text-sm">{authMessage}</div>}

            <div className="space-y-3">
              {authMode === 'signup' && (
                <input
                  type="text"
                  placeholder="Display Name"
                  value={authDisplayName}
                  onChange={(e) => setAuthDisplayName(e.target.value)}
                  className={`w-full border rounded-lg px-4 py-3 outline-none focus:ring-2 focus:ring-[#3B9B73] ${isDark ? 'bg-slate-800 border-[#838C95]/30 text-white' : 'bg-white border-[#838C95]/25'}`}
                />
              )}
              <input
                type="email"
                placeholder="Email"
                value={authEmail}
                onChange={(e) => setAuthEmail(e.target.value)}
                className={`w-full border rounded-lg px-4 py-3 outline-none focus:ring-2 focus:ring-[#3B9B73] ${isDark ? 'bg-slate-800 border-[#838C95]/30 text-white' : 'bg-white border-[#838C95]/25'}`}
              />
              {authMode !== 'magic' && (
                <input
                  type="password"
                  placeholder="Password"
                  value={authPassword}
                  onChange={(e) => setAuthPassword(e.target.value)}
                  className={`w-full border rounded-lg px-4 py-3 outline-none focus:ring-2 focus:ring-[#3B9B73] ${isDark ? 'bg-slate-800 border-[#838C95]/30 text-white' : 'bg-white border-[#838C95]/25'}`}
                />
              )}
              <button
                onClick={authMode === 'signup' ? handleSignUp : authMode === 'magic' ? handleMagicLink : handleLogin}
                disabled={authLoading || !authEmail || (authMode !== 'magic' && !authPassword)}
                className="w-full bg-[#318160] hover:bg-[#3B9B73] text-white py-3 rounded-lg font-bold transition-all disabled:opacity-50"
              >
                {authLoading ? 'Loading...' : authMode === 'signup' ? 'Create Account' : authMode === 'magic' ? 'Send Magic Link' : 'Sign In'}
              </button>
            </div>

            <div className={`mt-4 pt-4 border-t ${isDark ? 'border-[#838C95]/30' : 'border-[#838C95]/25'}`}>
              <div className="flex flex-col gap-2 text-sm text-center">
                {authMode === 'login' && (
                  <>
                    <button onClick={() => { setAuthMode('signup'); setAuthError(''); }} className={`${isDark ? 'text-[#3B9B73]' : 'text-[#318160]'} hover:underline`}>Need an account? Sign up</button>
                    <button onClick={() => { setAuthMode('magic'); setAuthError(''); }} className="text-[#5371AC] hover:underline">Use magic link instead</button>
                  </>
                )}
                {authMode === 'signup' && (
                  <button onClick={() => { setAuthMode('login'); setAuthError(''); }} className={`${isDark ? 'text-[#3B9B73]' : 'text-[#318160]'} hover:underline`}>Already have an account? Sign in</button>
                )}
                {authMode === 'magic' && (
                  <button onClick={() => { setAuthMode('login'); setAuthError(''); }} className={`${isDark ? 'text-[#3B9B73]' : 'text-[#318160]'} hover:underline`}>Use password instead</button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      <div className="max-w-3xl mx-auto">
        {/* Header - bigger version of the nav-bar logo treatment (moonlight
            glow + the same hand-drawn music note via Iconify), since this
            is the one other place "Tajar's Songbook" appears prominently,
            right at the site's entry point. */}
        <div className="text-center mb-8 pt-4">
          <div
            className="inline-flex items-center gap-3 px-6 py-4 rounded-2xl relative mb-2"
            style={{ background: 'rgba(226,232,245,0.08)', border: '1px solid rgba(226,232,245,0.35)', boxShadow: '0 0 20px rgba(226,232,245,0.3)' }}
          >
            <span style={{ fontSize: '20px', position: 'absolute', top: '-10px', right: '6px' }} aria-hidden="true">✨</span>
            <iconify-icon icon="streamline-freehand:music-note-1" style={{ fontSize: '2.25rem', color: '#E2E8F5' }} aria-hidden="true"></iconify-icon>
            <h1 className="text-2xl sm:text-3xl font-black tracking-tight" style={{ color: '#E2E8F5', fontFamily: "'Gloria Hallelujah', cursive" }}>
              Tajar's Songbook
            </h1>
          </div>
          {!user && (
            <p className={`text-sm mt-2 ${isDark ? 'text-[#838C95]' : 'text-[#838C95]'}`}>
              <button onClick={() => setShowAuthModal(true)} className={`${isDark ? 'text-[#3B9B73]' : 'text-[#318160]'} font-semibold hover:underline`}>Log in</button>
              {' '}to track favorites and pick up where you left off
            </p>
          )}
        </div>

        {/*
          Dashboard cards. Deliberately kept as independent, self-contained blocks
          (rather than one big layout) so this can become user-configurable later -
          reordering, hiding, or adding cards without restructuring the page.
        */}
        <div className="grid sm:grid-cols-2 gap-4">

          {/* Room card */}
          <div className={`${card} sm:col-span-2`}>
            <h2 className={cardTitle}>Sing Together</h2>
            <p className={cardBody}>Start a new room, or join one that's already going.</p>
            <div className="grid sm:grid-cols-2 gap-3">
              <button onClick={createRoom} disabled={roomLoading} className={primaryBtn}>
                {roomLoading ? 'Working...' : 'Start New Room'}
              </button>
              <div className="flex gap-2">
                <input
                  type="text"
                  placeholder="ROOM CODE"
                  value={roomCodeInput}
                  onChange={(e) => setRoomCodeInput(e.target.value.toUpperCase())}
                  onKeyPress={(e) => e.key === 'Enter' && joinRoom()}
                  className={`flex-1 border-2 rounded-xl px-3 text-center font-black tracking-widest outline-none focus:ring-4 focus:ring-[#3B9B73]/10 ${
                    isDark ? 'bg-slate-950 border-[#838C95]/25 text-white focus:border-[#3B9B73] placeholder:text-[#838C95]/60' : 'bg-[#318160]/5 border-[#318160]/15 text-slate-900 focus:border-[#3B9B73] placeholder:text-[#6E7881]'
                  }`}
                />
                <button onClick={joinRoom} disabled={roomLoading || !roomCodeInput} className="px-4 rounded-xl font-black text-white bg-[#318160] hover:bg-[#3B9B73] transition-all disabled:opacity-30">
                  Join
                </button>
              </div>
            </div>
          </div>

          {/* Explore songs card */}
          <div className={card}>
            <h2 className={cardTitle}>Explore Songs</h2>
            <p className={cardBody}>
              {totalSongCount ? `Browse all ${totalSongCount} songs` : 'Browse the full songbook'} — lyrics, chords, versions, and more.
            </p>
            <Link href="/songs" className={secondaryBtn} style={{ display: 'block', textAlign: 'center', textDecoration: 'none', marginTop: 'auto' }}>
              Browse Songs
            </Link>
          </div>

          {/* Tajar Tracks - each person's own insights and saved reports
              (pages/insights.js). Personal tier, so it leads blue. It needs
              an account, so logged-out visitors are asked to log in. */}
          <div className={card}>
            <h2 className={personalCardTitle}>Tajar Tracks</h2>
            <p className={cardBody}>Your songs, stats and reports — what you know, love, and want to learn, all in one place.</p>
            {user ? (
              <Link href="/insights" className={personalBtn} style={{ display: 'block', textAlign: 'center', textDecoration: 'none', marginTop: 'auto' }}>
                Open Tajar Tracks
              </Link>
            ) : (
              <button onClick={() => setShowAuthModal(true)} className={personalBtn} style={{ marginTop: 'auto' }}>
                Log in to see your tracks
              </button>
            )}
          </div>

          {/* Communities - placeholder for future feature. Purple, matching
              the style guide's Communities-tier color, even as a disabled
              placeholder - a real, concrete early use of that tier. */}
          <div className={`${card} opacity-60`}>
            <h2 className={communityCardTitle}>Communities</h2>
            <p className={cardBody}>Coming soon — find and sing with your group.</p>
            <button disabled className={communityBtn} style={{ cursor: 'not-allowed', marginTop: 'auto' }}>Coming Soon</button>
          </div>

        </div>

      </div>

      {/* Reports and dashboards pinned from Tajar Tracks (lib/homePins.js).
          Outside the narrow column above, so reports have room to spread out,
          and set well apart from the cards everyone sees. */}
      {user && (
        <div className="max-w-7xl mx-auto mt-12">
          <HomePins isDark={isDark} />
        </div>
      )}
    </div>
  );
}
