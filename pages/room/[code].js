import { useState, useEffect } from 'react';
import { useRouter } from 'next/router';
import Head from 'next/head';
import { getFilterableSongbooks, getAvailableSections, toggleInArray, sectionLabel } from '../../lib/songFilters';

const SUPABASE_URL = 'https://xjkboyiszwrclireyecd.supabase.co';
const SUPABASE_KEY = 'sb_publishable_E8eTKRrsLnSHEYMD2V2MhQ_S9XUSV5l';

export default function Room() {
  const router = useRouter();
  const { code } = router.query;
  const roomCode = code || '';
  
  const [view, setView] = useState('control');
  const [queue, setQueue] = useState([]);
  const [currentSong, setCurrentSong] = useState(null);
  const [sungSongs, setSungSongs] = useState([]);
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedSections, setSelectedSections] = useState([]);
  const [showSectionFilter, setShowSectionFilter] = useState(false);
  const [customSongInput, setCustomSongInput] = useState('');
  const [allSongs, setAllSongs] = useState([]);
  const [loading, setLoading] = useState(false);
  const [copied, setCopied] = useState(false);
  const [isDark, setIsDark] = useState(false);
  const [showLyrics, setShowLyrics] = useState(false);
  const [showLyricsOnTV, setShowLyricsOnTV] = useState(false);
  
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
  
  // Session history
  const [sessionHistory, setSessionHistory] = useState([]);
  const [historyLookback, setHistoryLookback] = useState(3); // number of sessions
  
  // Tag filtering state
  const [tags, setTags] = useState([]);
  const [songTags, setSongTags] = useState([]);
  const [songVersions, setSongVersions] = useState([]);
  const [songNotes, setSongNotes] = useState([]);
  const [songAliases, setSongAliases] = useState([]);
  const [includeTagIds, setIncludeTagIds] = useState([]); // "Also include" tags
  const [excludeTagIds, setExcludeTagIds] = useState([]); // "Exclude" tags
  const [includeMode, setIncludeMode] = useState('any'); // 'any' = OR, 'all' = AND, for includeTagIds
  const [songbookIds, setSongbookIds] = useState([]); // multi-select; [] = no songbook restriction
  const [sectionDefs, setSectionDefs] = useState([]); // raw songbook_sections rows: {songbook_id, section_code, section_name}
  const [personalTagValues, setPersonalTagValues] = useState([]); // multi-select, OR logic
  const [excludePersonalTagValues, setExcludePersonalTagValues] = useState([]);
  const [userPreferences, setUserPreferences] = useState({}); // song_id -> preference row (for personal_tags)
  const [statusOptions, setStatusOptions] = useState([]); // from option_lists, list_key='status_options'
  const [userStatusMap, setUserStatusMap] = useState({}); // song_id -> [value_key, ...]
  const [statusFilter, setStatusFilter] = useState([]);
  const [excludeStatusFilter, setExcludeStatusFilter] = useState([]);
  
  // Expanded notes tracking (which note types are currently shown)
  const [expandedNotes, setExpandedNotes] = useState([]);
  
  // Group data
  const [songGroups, setSongGroups] = useState([]);
  const [songGroupMembers, setSongGroupMembers] = useState([]);
  const [songbookEntries, setSongbookEntries] = useState([]);
  const [songbooks, setSongbooks] = useState([]);
  
  // Group prompt modal
  const [groupPrompt, setGroupPrompt] = useState(null); // { song, groups } when showing prompt

  // Toast notification
  const [toast, setToast] = useState(null); // { message, type }
  
  // Collapsible sections
  const [showQueue, setShowQueue] = useState(true);
  const [showAddSong, setShowAddSong] = useState(true);
  
  // Expanded lyrics in search
  const [expandedLyrics, setExpandedLyrics] = useState([]); // array of song IDs
  
  // Expanded flag details
  const [expandedFlags, setExpandedFlags] = useState([]); // array of flag IDs
  
  // Admin menu dropdown
  const [showAdminMenu, setShowAdminMenu] = useState(false);
  
  // Song flags
  const [songFlags, setSongFlags] = useState([]);

  // Show toast helper
  const showToast = (message, type = 'success') => {
    setToast({ message, type });
    setTimeout(() => setToast(null), 3000);
  };

  // Helper function to get auth headers (uses user token if available, otherwise anon key)
  const getAuthHeaders = (includeContentType = true) => {
    const token = localStorage.getItem('supabase_access_token') || SUPABASE_KEY;
    const headers = {
      'apikey': SUPABASE_KEY,
      'Authorization': `Bearer ${token}`
    };
    if (includeContentType) {
      headers['Content-Type'] = 'application/json';
    }
    return headers;
  };

  useEffect(() => {
    const darkModeQuery = window.matchMedia('(prefers-color-scheme: dark)');
    setIsDark(darkModeQuery.matches);
    const handler = (e) => setIsDark(e.matches);
    darkModeQuery.addEventListener('change', handler);
    return () => darkModeQuery.removeEventListener('change', handler);
  }, []);

  // Check for existing auth session on load
  useEffect(() => {
    checkAuthSession();
  }, []);

  useEffect(() => { loadSongs(); loadTags(); loadStatusOptions(); }, []);
  useEffect(() => { loadUserPreferences(); }, [user]);

  // Load session history when user changes
  useEffect(() => {
    if (user) {
      loadSessionHistory();
    } else {
      setSessionHistory([]);
    }
  }, [user]);

  useEffect(() => {
    if (!roomCode) return;
    const interval = setInterval(() => { loadRoomData(); }, 2000);
    return () => clearInterval(interval);
  }, [roomCode]);

  // Auth functions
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
      
      // If token expired, try to refresh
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
      const res = await fetch(`${SUPABASE_URL}/rest/v1/user_profiles?id=eq.${userId}`, {
        headers: { 'apikey': SUPABASE_KEY, 'Authorization': `Bearer ${localStorage.getItem('supabase_access_token')}` }
      });
      const data = await res.json();
      if (data.length > 0) setUserProfile(data[0]);
    } catch (error) { console.error('Error loading profile:', error); }
  };

  const loadSessionHistory = async () => {
    if (!user) return;
    try {
      const res = await fetch(`${SUPABASE_URL}/rest/v1/session_history?user_id=eq.${user.id}&order=sung_at.desc`, {
        headers: { 'apikey': SUPABASE_KEY, 'Authorization': `Bearer ${localStorage.getItem('supabase_access_token')}` }
      });
      const data = await res.json();
      setSessionHistory(data);
    } catch (error) { console.error('Error loading history:', error); }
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
      // Notify _app.js to update nav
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

  const handleLogout = () => {
    localStorage.removeItem('supabase_access_token');
    localStorage.removeItem('supabase_refresh_token');
    setUser(null);
    setUserProfile(null);
    setSessionHistory([]);
  };

  const resetAuthForm = () => {
    setAuthEmail('');
    setAuthPassword('');
    setAuthDisplayName('');
    setAuthError('');
    setAuthMessage('');
  };

  const recordSongSung = async (songId) => {
    if (!user) return;
    try {
      await fetch(`${SUPABASE_URL}/rest/v1/session_history`, {
        method: 'POST',
        headers: { 
          'apikey': SUPABASE_KEY, 
          'Authorization': `Bearer ${localStorage.getItem('supabase_access_token')}`,
          'Content-Type': 'application/json',
          'Prefer': 'return=minimal'
        },
        body: JSON.stringify({
          user_id: user.id,
          song_id: songId,
          room_id: roomCode
        })
      });
      loadSessionHistory();
    } catch (error) { console.error('Error recording song:', error); }
  };

  // Get unique session dates for history lookback
  const getRecentSessionDates = () => {
    const dates = [...new Set(sessionHistory.map(h => h.session_date))];
    return dates.slice(0, historyLookback);
  };

  // Get song IDs sung in recent sessions
  const getRecentlySungSongIds = () => {
    const recentDates = getRecentSessionDates();
    return sessionHistory
      .filter(h => recentDates.includes(h.session_date))
      .map(h => h.song_id);
  };

  const loadSongs = async () => {
    try {
      const [songsRes, versionsRes, notesRes, aliasesRes, groupsRes, membersRes, entriesRes, songbooksRes, sectionDefsRes, flagsRes] = await Promise.all([
        fetch(`${SUPABASE_URL}/rest/v1/songs?select=*&order=title.asc`, {
          headers: getAuthHeaders(false)
        }),
        fetch(`${SUPABASE_URL}/rest/v1/song_versions?select=*`, {
          headers: getAuthHeaders(false)
        }),
        fetch(`${SUPABASE_URL}/rest/v1/song_notes?select=*`, {
          headers: getAuthHeaders(false)
        }),
        fetch(`${SUPABASE_URL}/rest/v1/song_aliases?select=*`, {
          headers: getAuthHeaders(false)
        }),
        fetch(`${SUPABASE_URL}/rest/v1/song_groups?select=*`, {
          headers: getAuthHeaders(false)
        }),
        fetch(`${SUPABASE_URL}/rest/v1/song_group_members?select=*&order=position_in_group.asc`, {
          headers: getAuthHeaders(false)
        }),
        fetch(`${SUPABASE_URL}/rest/v1/song_songbook_entries?select=*`, {
          headers: getAuthHeaders(false)
        }),
        fetch(`${SUPABASE_URL}/rest/v1/songbooks?select=*&order=display_order.asc`, {
          headers: getAuthHeaders(false)
        }),
        fetch(`${SUPABASE_URL}/rest/v1/songbook_sections?select=*`, {
          headers: getAuthHeaders(false)
        }),
        fetch(`${SUPABASE_URL}/rest/v1/song_flags?select=*`, {
          headers: getAuthHeaders(false)
        })
      ]);
      
      // Parse responses and ensure they're arrays
      const songs = await songsRes.json();
      const versions = await versionsRes.json();
      const notes = await notesRes.json();
      const aliases = await aliasesRes.json();
      const groups = await groupsRes.json();
      const members = await membersRes.json();
      const entries = await entriesRes.json();
      const books = await songbooksRes.json();
      const sectionDefsData = await sectionDefsRes.json();
      const flags = await flagsRes.json();
      
      // Only set state if we got arrays (not error objects)
      if (Array.isArray(songs)) setAllSongs(songs);
      if (Array.isArray(versions)) setSongVersions(versions);
      if (Array.isArray(notes)) setSongNotes(notes);
      if (Array.isArray(aliases)) setSongAliases(aliases);
      if (Array.isArray(groups)) setSongGroups(groups);
      if (Array.isArray(members)) setSongGroupMembers(members);
      if (Array.isArray(entries)) setSongbookEntries(entries);
      if (Array.isArray(books)) setSongbooks(books);
      if (Array.isArray(sectionDefsData)) setSectionDefs(sectionDefsData);
      if (Array.isArray(flags)) setSongFlags(flags);
    } catch (error) { console.error('Error loading songs:', error); }
  };

  // Get flags for a song
  const getSongFlags = (songId) => songFlags.filter(f => f.song_id === songId);

  // Get the default singalong version for a song
  const getDefaultVersion = (songId) => {
    return songVersions.find(v => v.song_id === songId && v.is_default_singalong) 
      || songVersions.find(v => v.song_id === songId);
  };

  // Check if a song has any version with lyrics
  const songHasLyrics = (songId) => {
    return songVersions.some(v => v.song_id === songId && v.lyrics_content);
  };

  // Get aliases for a song
  const getSongAliases = (songId) => songAliases.filter(a => a.song_id === songId);

  // Get all versions for a song
  const getSongVersions = (songId) => songVersions.filter(v => v.song_id === songId);

  // Get groups that a song belongs to
  const getGroupsForSong = (songId) => {
    const memberEntries = songGroupMembers.filter(m => m.song_id === songId);
    return memberEntries.map(m => songGroups.find(g => g.id === m.group_id)).filter(Boolean);
  };

  // Get members of a group (in order)
  const getGroupMembers = (groupId) => {
    return songGroupMembers
      .filter(m => m.group_id === groupId)
      .sort((a, b) => a.position_in_group - b.position_in_group);
  };

  // Get page info for a group from songbook entries
  const getGroupPage = (groupId) => {
    // Get primary songbook entry, or fall back to any entry
    const primarySongbook = songbooks.find(sb => sb.is_primary);
    let entry = songbookEntries.find(e => e.song_group_id === groupId && e.songbook_id === primarySongbook?.id);
    if (!entry) {
      entry = songbookEntries.find(e => e.song_group_id === groupId);
    }
    return entry ? { page: entry.page, section: entry.section } : null;
  };

  // ---------- Filtering (songbook / section / include-exclude tags / personal tags) ----------

  // Only offer songbooks that actually have songs in them
  const filterableSongbooks = getFilterableSongbooks(songbooks, songbookEntries);

  // Sections defined for the currently-selected songbook(s) - real section
  // records (id, name, optional code), not derived from which songs happen to
  // occupy them. Empty if no songbook is selected.
  const availableSections = getAvailableSections(sectionDefs, songbookIds);

  // All personal tags currently in use by this user, across any song
  const allPersonalTags = [...new Set(
    Object.values(userPreferences).flatMap(p => p.personal_tags || [])
  )].sort();

  // No auto-selected defaults - starts fully unfiltered, matching how the
  // songs page works. A "default songbook" is a personal/group preference
  // concept we haven't built yet; nothing should be silently pre-chosen for
  // everyone until that actually exists.

  // The full song-eligibility check for filtering (random generator + search list).
  // Empty songbook/section selections mean "no restriction on this axis" -
  // same semantics as the songs page - not "show nothing". Include-tag,
  // personal-tag, and status criteria can all surface a song even when
  // sections ARE restricted, same treatment as tags. Exclude (of any kind)
  // always wins regardless of anything else.
  const songMatchesRoomFilters = (song) => {
    if (songHasAnyTag(song.id, excludeTagIds)) return false;

    const myPersonalTags = userPreferences[song.id]?.personal_tags || [];
    if (excludePersonalTagValues.length > 0 && excludePersonalTagValues.some(t => myPersonalTags.includes(t))) return false;

    const myStatuses = userStatusMap[song.id] || [];
    if (excludeStatusFilter.length > 0 && excludeStatusFilter.some(s => myStatuses.includes(s))) return false;

    const entries = songbookEntries.filter(e => e.song_id === song.id);
    const relevantEntries = songbookIds.length > 0
      ? entries.filter(e => songbookIds.includes(e.songbook_id))
      : entries;
    if (songbookIds.length > 0 && relevantEntries.length === 0) return false;

    const matchesSection = selectedSections.length > 0
      ? relevantEntries.some(e => selectedSections.includes(e.section_id))
      : true;

    const matchesIncludeTags = includeTagIds.length > 0
      ? (includeMode === 'all' ? songHasAllTags(song.id, includeTagIds) : songHasAnyTag(song.id, includeTagIds))
      : false;

    const matchesPersonalTags = personalTagValues.length > 0
      ? personalTagValues.some(t => myPersonalTags.includes(t))
      : false;

    const matchesStatus = statusFilter.length > 0
      ? statusFilter.some(s => myStatuses.includes(s))
      : false;

    return matchesSection || matchesIncludeTags || matchesPersonalTags || matchesStatus;
  };


  // Get page info for a song from songbook entries
  const getSongPage = (songId) => {
    // Get primary songbook entry
    const primarySongbook = songbooks.find(sb => sb.is_primary);
    const primaryEntry = songbookEntries.find(e => e.song_id === songId && e.songbook_id === primarySongbook?.id);
    
    // Get old songbook entry (display_order 2 = pre-2025)
    const oldSongbook = songbooks.find(sb => sb.display_order === 2);
    const oldEntry = songbookEntries.find(e => e.song_id === songId && e.songbook_id === oldSongbook?.id);
    
    return {
      page: primaryEntry?.page || null,
      section: primaryEntry?.section || null,
      section_id: primaryEntry?.section_id || null,
      old_page: oldEntry?.page || null
    };
  };

  // Get display string for page info
  const formatPageDisplay = (pageInfo) => {
    if (!pageInfo) return 'N/A';
    const { page, old_page } = pageInfo;
    if (!page && !old_page) return 'N/A';
    if (page && old_page) return `${page} (${old_page})`;
    return page || old_page || 'N/A';
  };

  // Get notes for a song by type
  const getNotesForSong = (songId) => {
    return songNotes.filter(n => n.song_id === songId);
  };

  // Get notes for a song grouped by type
  const getNotesByType = (songId, noteType) => {
    return songNotes.filter(n => n.song_id === songId && n.note_type === noteType);
  };

  // Toggle a note type expansion
  const toggleNoteType = (noteType) => {
    setExpandedNotes(prev => 
      prev.includes(noteType) 
        ? prev.filter(t => t !== noteType)
        : [...prev, noteType]
    );
  };

  // Note type display names
  const NOTE_TYPE_LABELS = {
    'round_instruction': 'Round Instructions',
    'performance_instruction': 'Performance Tips',
    'history': 'History',
    'pronunciation': 'Pronunciation',
    'call_response_structure': 'Call & Response',
    'accompaniment': 'Accompaniment',
    'fill_in_blank': 'Fill in the Blank',
    'alternate_verse_info': 'Alternate Verses',
    'other': 'Notes'
  };

  // Instruction types (shown above lyrics)
  const INSTRUCTION_TYPES = ['round_instruction', 'performance_instruction', 'call_response_structure'];

  // Get the full song object for the current song (to get ID for notes lookup)
  const getCurrentSongFull = () => {
    if (!currentSong) return null;
    return allSongs.find(s => s.title === currentSong.title);
  };

  const loadTags = async () => {
    try {
      const [tagsRes, songTagsRes] = await Promise.all([
        fetch(`${SUPABASE_URL}/rest/v1/tags?select=*&order=name.asc`, {
          headers: getAuthHeaders(false)
        }),
        fetch(`${SUPABASE_URL}/rest/v1/song_tags?select=*`, {
          headers: getAuthHeaders(false)
        })
      ]);
      setTags(await tagsRes.json());
      setSongTags(await songTagsRes.json());
    } catch (error) { console.error('Error loading tags:', error); }
  };

  // Load this user's personal preferences (used here only for personal tags filtering)
  const loadUserPreferences = async () => {
    if (!user) { setUserPreferences({}); setUserStatusMap({}); return; }
    try {
      const res = await fetch(`${SUPABASE_URL}/rest/v1/user_song_preferences?user_id=eq.${user.id}&select=song_id,personal_tags`, {
        headers: getAuthHeaders(false)
      });
      const data = await res.json();
      const map = {};
      if (Array.isArray(data)) data.forEach(p => { map[p.song_id] = p; });
      setUserPreferences(map);

      const statusRes = await fetch(`${SUPABASE_URL}/rest/v1/user_song_status?user_id=eq.${user.id}`, { headers: getAuthHeaders(false) });
      const statusData = await statusRes.json();
      const statusMap = {};
      if (Array.isArray(statusData)) {
        statusData.forEach(s => {
          if (!statusMap[s.song_id]) statusMap[s.song_id] = [];
          statusMap[s.song_id].push(s.value_key);
        });
      }
      setUserStatusMap(statusMap);
    } catch (error) { console.error('Error loading user preferences:', error); }
  };

  const loadStatusOptions = async () => {
    try {
      const res = await fetch(`${SUPABASE_URL}/rest/v1/option_lists?list_key=eq.status_options&select=*&order=display_order.asc`, { headers: getAuthHeaders(false) });
      const data = await res.json();
      if (Array.isArray(data)) setStatusOptions(data);
    } catch (error) { console.error('Error loading status options:', error); }
  };

  // Helper: Check if song has a specific tag
  const songHasTag = (songId, tagId) => {
    return songTags.some(st => st.song_id === songId && st.tag_id === tagId);
  };

  // Helper: Check if song has ANY of the given tags
  const songHasAnyTag = (songId, tagIds) => {
    if (!tagIds || tagIds.length === 0) return false;
    return tagIds.some(tagId => songHasTag(songId, tagId));
  };

  // Helper: Check if song has ALL of the given tags
  const songHasAllTags = (songId, tagIds) => {
    if (!tagIds || tagIds.length === 0) return false;
    return tagIds.every(tagId => songHasTag(songId, tagId));
  };

  const createRoom = async () => {
    const code = generateRoomCode();
    setLoading(true);
    try {
      const response = await fetch(`${SUPABASE_URL}/rest/v1/rooms`, {
        method: 'POST',
        headers: { ...getAuthHeaders(), 'Prefer': 'return=minimal' },
        body: JSON.stringify({ id: code, current_song: null, sung_songs: [] })
      });
      if (response.ok) setRoomCode(code);
    } catch (error) { console.error('Error creating room:', error); }
    setLoading(false);
  };

  const joinRoom = async () => {
    const code = roomCodeInput.toUpperCase().trim();
    if (!code) return;
    setLoading(true);
    try {
      const response = await fetch(`${SUPABASE_URL}/rest/v1/rooms?id=eq.${code}&select=*`, {
        headers: getAuthHeaders(false)
      });
      const data = await response.json();
      if (data && data.length > 0) { setRoomCode(code); await loadRoomData(); }
      else alert('Room not found!');
    } catch (error) { console.error('Error joining room:', error); alert('Error joining room'); }
    setLoading(false);
  };

  const loadRoomData = async () => {
    if (!roomCode) return;
    try {
      const roomResponse = await fetch(`${SUPABASE_URL}/rest/v1/rooms?id=eq.${roomCode}&select=*`, {
        headers: getAuthHeaders(false)
      });
      const roomData = await roomResponse.json();
      if (roomData && roomData.length > 0) {
        setCurrentSong(roomData[0].current_song);
        setSungSongs(roomData[0].sung_songs || []);
        setShowLyricsOnTV(roomData[0].show_lyrics_on_tv || false);
      }
      const queueResponse = await fetch(`${SUPABASE_URL}/rest/v1/queue?room_id=eq.${roomCode}&select=*&order=position.asc`, {
        headers: getAuthHeaders(false)
      });
      setQueue((await queueResponse.json()) || []);
    } catch (error) { console.error('Error loading room data:', error); }
  };

  const updateRoom = async (updates) => {
    try {
      await fetch(`${SUPABASE_URL}/rest/v1/rooms?id=eq.${roomCode}`, {
        method: 'PATCH',
        headers: { ...getAuthHeaders(), 'Prefer': 'return=minimal' },
        body: JSON.stringify(updates)
      });
    } catch (error) { console.error('Error updating room:', error); }
  };

  // Try to add a song - checks for groups first
  const tryAddToQueue = (song, requester = 'Someone') => {
    // Check if song is in any groups
    const groups = getGroupsForSong(song.id);
    if (groups.length > 0) {
      // Show group prompt
      setGroupPrompt({ song, groups });
    } else {
      // No groups, add directly
      addSongToQueue(song, requester);
    }
  };

  // Add a single song to queue (internal)
  const addSongToQueue = async (song, requester = 'Someone', skipWarning = false) => {
    // Check if already in queue
    const inQueue = queue.some(s => s.song_title === song.title);
    // Check if already sung
    const alreadySung = sungSongs.some(s => s.title === song.title);
    // Check if currently playing
    const nowPlaying = currentSong?.title === song.title;
    
    // Show warning if duplicate (unless skipping warning)
    if (!skipWarning && (inQueue || alreadySung || nowPlaying)) {
      const reasons = [];
      if (nowPlaying) reasons.push('currently playing');
      if (inQueue) reasons.push('already in queue');
      if (alreadySung) reasons.push('already sung');
      
      if (!confirm(`"${song.title}" is ${reasons.join(' and ')}. Add anyway?`)) {
        return;
      }
    }
    
    const maxPosition = queue.length > 0 ? Math.max(...queue.map(s => s.position)) : -1;
    const version = getDefaultVersion(song.id);
    const pageInfo = getSongPage(song.id);
    try {
      await fetch(`${SUPABASE_URL}/rest/v1/queue`, {
        method: 'POST',
        headers: { ...getAuthHeaders(), 'Prefer': 'return=minimal' },
        body: JSON.stringify({
          room_id: roomCode,
          song_id: song.id || null,
          song_title: song.title,
          song_page: pageInfo.page,
          song_section: pageInfo.section,
          requester: requester,
          position: maxPosition + 1,
          old_page: pageInfo.old_page || null,
          has_lyrics: !!version?.lyrics_content,
          lyrics_text: version?.lyrics_content || null,
          is_group: false,
          group_id: null
        })
      });
      showToast(`✓ "${song.title}" added to queue`);
    } catch (error) { console.error('Error adding to queue:', error); }
    await loadRoomData();
  };

  // Add a group to queue
  const addGroupToQueue = async (group, requester = 'Someone') => {
    // Check if group already in queue
    const inQueue = queue.some(s => s.group_id === group.id);
    const alreadySung = sungSongs.some(s => s.group_id === group.id);
    const nowPlaying = currentSong?.group_id === group.id;
    
    if (inQueue || alreadySung || nowPlaying) {
      const reasons = [];
      if (nowPlaying) reasons.push('currently playing');
      if (inQueue) reasons.push('already in queue');
      if (alreadySung) reasons.push('already sung');
      
      if (!confirm(`"${group.group_name}" is ${reasons.join(' and ')}. Add anyway?`)) {
        return;
      }
    }
    
    const maxPosition = queue.length > 0 ? Math.max(...queue.map(s => s.position)) : -1;
    const pageInfo = getGroupPage(group.id);
    const members = getGroupMembers(group.id);
    
    // Build combined lyrics from fragment_lyrics
    const combinedLyrics = members.map(m => {
      const song = allSongs.find(s => s.id === m.song_id);
      const songName = song?.title || 'Unknown';
      const lyrics = m.fragment_lyrics || '';
      return `═══ ${songName} ═══\n${lyrics}`;
    }).join('\n\n');
    
    try {
      await fetch(`${SUPABASE_URL}/rest/v1/queue`, {
        method: 'POST',
        headers: { ...getAuthHeaders(), 'Prefer': 'return=minimal' },
        body: JSON.stringify({
          room_id: roomCode,
          song_title: group.group_name,
          song_page: pageInfo?.page || 'N/A',
          song_section: pageInfo?.section || 'S',
          requester: requester,
          position: maxPosition + 1,
          old_page: null, // Groups don't have old_page in new structure
          has_lyrics: true,
          lyrics_text: combinedLyrics,
          is_group: true,
          group_id: group.id,
          group_instructions: group.instructions
        })
      });
      showToast(`✓ "${group.group_name}" added to queue`);
    } catch (error) { console.error('Error adding group to queue:', error); }
    setGroupPrompt(null);
    await loadRoomData();
  };

  // Handle group prompt selection
  const handleGroupPromptChoice = (choice, group = null) => {
    if (choice === 'song') {
      addSongToQueue(groupPrompt.song, 'Someone');
    } else if (choice === 'group' && group) {
      addGroupToQueue(group, 'Someone');
    }
    setGroupPrompt(null);
  };

  // Legacy function name for compatibility
  const addToQueue = async (song, requester = 'Someone') => {
    tryAddToQueue(song, requester);
  };

  const generateRandomSong = () => {
    const availableSongs = allSongs.filter(song => {
      // Already sung? Skip
      if (sungSongs.some(s => s.title === song.title)) return false;
      
      // Already in queue? Skip
      if (queue.some(s => s.song_title === song.title)) return false;
      
      return songMatchesRoomFilters(song);
    });
    if (availableSongs.length === 0) { alert('No songs available with current filters!'); return; }
    
    // Weight songs by history (if user is logged in)
    const recentlySungIds = getRecentlySungSongIds();
    let randomSong;
    
    if (user && recentlySungIds.length > 0) {
      // Separate songs into "not recently sung" and "recently sung"
      const notRecentlySung = availableSongs.filter(s => !recentlySungIds.includes(s.id));
      const recentlySung = availableSongs.filter(s => recentlySungIds.includes(s.id));
      
      if (notRecentlySung.length > 0) {
        // Prefer songs not recently sung (90% chance if available)
        if (Math.random() < 0.9) {
          randomSong = notRecentlySung[Math.floor(Math.random() * notRecentlySung.length)];
        } else {
          randomSong = availableSongs[Math.floor(Math.random() * availableSongs.length)];
        }
      } else {
        // All songs have been sung recently - pick any
        randomSong = availableSongs[Math.floor(Math.random() * availableSongs.length)];
      }
    } else {
      // No user or no history - pure random
      randomSong = availableSongs[Math.floor(Math.random() * availableSongs.length)];
    }
    
    // For random, skip the group prompt and add song directly
    addSongToQueue(randomSong, 'Random');
  };

  const playSong = async (song) => {
    const songObj = {
      title: song.song_title,
      page: song.song_page,
      section: song.song_section,
      old_page: song.old_page,
      has_lyrics: song.has_lyrics || false,
      lyrics_text: song.lyrics_text || null,
      is_group: song.is_group || false,
      group_id: song.group_id || null,
      group_instructions: song.group_instructions || null
    };
    await updateRoom({ current_song: songObj, sung_songs: [...sungSongs, songObj] });
    
    // Record in user's session history
    if (song.song_id) {
      recordSongSung(song.song_id);
    }
    
    try {
      await fetch(`${SUPABASE_URL}/rest/v1/queue?id=eq.${song.id}`, {
        method: 'DELETE',
        headers: getAuthHeaders(false)
      });
    } catch (error) { console.error('Error removing from queue:', error); }
    await loadRoomData();
  };

  const moveInQueue = async (song, direction) => {
    const currentIndex = queue.findIndex(s => s.id === song.id);
    const newIndex = currentIndex + direction;
    if (newIndex < 0 || newIndex >= queue.length) return;
    const otherSong = queue[newIndex];
    try {
      await fetch(`${SUPABASE_URL}/rest/v1/queue?id=eq.${song.id}`, {
        method: 'PATCH',
        headers: { ...getAuthHeaders(), 'Prefer': 'return=minimal' },
        body: JSON.stringify({ position: otherSong.position })
      });
      await fetch(`${SUPABASE_URL}/rest/v1/queue?id=eq.${otherSong.id}`, {
        method: 'PATCH',
        headers: { ...getAuthHeaders(), 'Prefer': 'return=minimal' },
        body: JSON.stringify({ position: song.position })
      });
      await loadRoomData();
    } catch (error) { console.error('Error reordering queue:', error); }
  };

  const removeFromQueue = async (id) => {
    try {
      await fetch(`${SUPABASE_URL}/rest/v1/queue?id=eq.${id}`, {
        method: 'DELETE',
        headers: getAuthHeaders(false)
      });
      await loadRoomData();
    } catch (error) { console.error('Error removing from queue:', error); }
  };

  const toggleSection = (section) => {
    setSelectedSections(selectedSections.includes(section)
      ? selectedSections.filter(s => s !== section)
      : [...selectedSections, section]);
  };

  const addCustomSong = () => {
    if (customSongInput.trim()) {
      addToQueue({ title: customSongInput.trim(), page: 'Custom', section: 'Custom' });
      setCustomSongInput('');
    }
  };

  const copyRoomCode = () => {
    navigator.clipboard.writeText(roomCode);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  // Helper to normalize search terms (remove leading articles)
  const normalizeForSearch = (text) => {
    if (!text) return '';
    return text.toLowerCase().trim().replace(/^(the|a|an)\s+/i, '');
  };

  const filteredSongs = allSongs.filter(song => {
    // First apply songbook/section/tag filters (same logic as random generator)
    if (!songMatchesRoomFilters(song)) return false;
    const pageInfo = getSongPage(song.id);
    
    // Then apply search filter
    const searchLower = normalizeForSearch(searchTerm);
    if (!searchLower) return true;
    
    const titleNormalized = normalizeForSearch(song.title);
    const matchesTitle = titleNormalized.includes(searchLower) || song.title.toLowerCase().includes(searchTerm.toLowerCase().trim());
    
    // Get page info from songbook entries
    const page = pageInfo.page;
    const oldPage = pageInfo.old_page;
    const matchesPage = (page && page.toLowerCase().includes(searchLower)) || 
                        (oldPage && oldPage.toLowerCase().includes(searchLower));
    
    const sectionDef = sectionDefs.find(d => d.id === pageInfo.section_id);
    const sectionName = sectionDef?.section_name || "";
    const matchesSectionSearch = (sectionDef?.section_code?.toLowerCase() === searchLower) ||
                           sectionName.toLowerCase().includes(searchLower);
    
    // Search in aliases
    const aliases = getSongAliases(song.id);
    const matchesAlias = aliases.some(a => normalizeForSearch(a.alias_title).includes(searchLower));
    
    // Search in lyrics
    const lyrics = getSongVersions(song.id).map(v => v.lyrics_content?.toLowerCase() || '').join(' ');
    const matchesLyrics = lyrics.includes(searchLower);
    
    return matchesTitle || matchesPage || matchesSectionSearch || matchesAlias || matchesLyrics;
  });

  // Redirect to home if no room code (shouldn't happen in normal flow)
  if (!roomCode) {
    return (
      <div className={`min-h-screen flex items-center justify-center ${isDark ? 'bg-slate-950' : 'bg-green-50'}`}>
        <div className="text-center">
          <div className="text-4xl mb-4"><i className="ti ti-music" aria-hidden="true"></i></div>
          <p className={isDark ? 'text-white' : 'text-slate-900'}>Loading room...</p>
        </div>
      </div>
    );
  }

  // Display View - Full Screen Lyrics (with sidebar on large screens, column on mobile)
if (view === 'display' && showLyrics && currentSong) {
  const isGroup = currentSong.is_group;
  const groupInstructions = currentSong.group_instructions;
  
  // For groups, get notes and years from all member songs
  // For single songs, get from the single song
  let currentNotes = [];
  let yearsWritten = [];
  
  if (isGroup && currentSong.group_id) {
    const members = getGroupMembers(currentSong.group_id);
    members.forEach(m => {
      const memberSong = allSongs.find(s => s.id === m.song_id);
      if (memberSong) {
        const notes = getNotesForSong(memberSong.id);
        notes.forEach(n => currentNotes.push({ ...n, songTitle: memberSong.title }));
        if (memberSong.year_written) {
          yearsWritten.push({ title: memberSong.title, year: memberSong.year_written });
        }
      }
    });
  } else {
    const currentSongFull = getCurrentSongFull();
    const songId = currentSongFull?.id;
    currentNotes = songId ? getNotesForSong(songId) : [];
    if (currentSongFull?.year_written) {
      yearsWritten.push({ title: currentSongFull.title, year: currentSongFull.year_written });
    }
  }
  
  // Group notes by type
  const instructionNotes = currentNotes.filter(n => INSTRUCTION_TYPES.includes(n.note_type));
  const otherNotes = currentNotes.filter(n => !INSTRUCTION_TYPES.includes(n.note_type));
  
  // Get unique note types for buttons
  const availableNoteTypes = [...new Set(currentNotes.map(n => n.note_type))];
  const instructionTypes = availableNoteTypes.filter(t => INSTRUCTION_TYPES.includes(t));
  const otherTypes = availableNoteTypes.filter(t => !INSTRUCTION_TYPES.includes(t));

  return (
    <>
      <Head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="true" />
        <link href="https://fonts.googleapis.com/css2?family=Gloria+Hallelujah&family=Atkinson+Hyperlegible:wght@400;700&display=swap" rel="stylesheet" />
      </Head>
    <div className={`min-h-screen ${isDark ? 'bg-[#0f172a]' : 'bg-[#f8fafc]'} text-white`} style={{ fontFamily: "'Atkinson Hyperlegible', sans-serif" }}>
      {/* Mobile Layout (column) - show on screens smaller than xl (1280px) */}
      <div className="xl:hidden flex flex-col min-h-screen">
        {/* Mobile Header */}
        <div className="sticky top-0 bg-black/80 backdrop-blur p-4 z-10 border-b border-white/10">
          <div className="flex items-center justify-between">
            <button 
              onClick={() => setShowLyrics(false)} 
              className="bg-white/20 hover:bg-white/30 px-4 py-2 rounded-lg transition-colors"
            >
              ← Back
            </button>
            <div className="text-center flex-1 mx-4">
              <div className="text-base font-bold truncate">{currentSong.title}</div>
              <div className="text-xs text-[#3B9B73]">
                Page {currentSong.page}{currentSong.old_page ? ` (${currentSong.old_page})` : ''}
              </div>
            </div>
            <div className="w-16"></div>
          </div>
        </div>

        {/* Mobile Content */}
        <div className="flex-1 overflow-y-auto p-4">
          {/* Instruction Note Buttons (above lyrics) */}
          {instructionTypes.length > 0 && (
            <div className="space-y-2 mb-4">
              {/* Group instructions (if this is a group) */}
              {isGroup && groupInstructions && (
                <div className="p-4 bg-[#318160]/15 rounded-xl text-[#D4EDE1] text-sm mb-4 border border-[#318160]/40">
                  <div className="font-bold text-[#3B9B73] mb-2">Group Instructions</div>
                  <p className="whitespace-pre-wrap">{groupInstructions}</p>
                </div>
              )}
              
              {instructionTypes.map(noteType => (
                <div key={noteType}>
                  <button
                    onClick={() => toggleNoteType(noteType)}
                    className={`w-full text-left px-4 py-3 rounded-xl font-bold transition-colors ${
                      expandedNotes.includes(noteType) 
                        ? 'bg-[#C35522] text-white' 
                        : 'bg-[#C35522]/20 text-[#D45D25] hover:bg-[#C35522]/40'
                    }`}
                  >
                    {expandedNotes.includes(noteType) ? '▼' : '▶'} {NOTE_TYPE_LABELS[noteType] || noteType}
                  </button>
                  {expandedNotes.includes(noteType) && (
                    <div className="mt-2 p-4 bg-[#C35522]/15 rounded-xl text-[#F3DCC9] text-sm">
                      {currentNotes.filter(n => n.note_type === noteType).map((note, i) => (
                        <p key={i} className={i > 0 ? 'mt-2' : ''}>
                          {note.songTitle && isGroup && <span className="text-[#D45D25] font-bold">{note.songTitle}: </span>}
                          {note.note_content}
                        </p>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}

          {/* Lyrics */}
          <div className="text-center mb-6">
            {currentSong.lyrics_text ? (
              <div className="text-lg leading-relaxed whitespace-pre-wrap">
                {currentSong.lyrics_text}
              </div>
            ) : (
              <div className="text-[#838C95] py-8">
                <div className="text-5xl mb-4"><i className="ti ti-file-text" aria-hidden="true"></i></div>
                <div>No lyrics available for this song</div>
              </div>
            )}
            
            {/* Year(s) written */}
            {yearsWritten.length > 0 && (
              <div className="mt-6 text-sm text-[#838C95] italic">
                {yearsWritten.length === 1 ? (
                  `Written: ${yearsWritten[0].year}`
                ) : (
                  yearsWritten.map((y, i) => (
                    <span key={i}>{i > 0 && ' • '}{y.title}: {y.year}</span>
                  ))
                )}
              </div>
            )}
          </div>

          {/* Other Note Buttons (below lyrics) */}
          {otherTypes.length > 0 && (
            <div className="space-y-2 mb-4">
              {otherTypes.map(noteType => (
                <div key={noteType}>
                  <button
                    onClick={() => toggleNoteType(noteType)}
                    className={`w-full text-left px-4 py-3 rounded-xl font-bold transition-colors ${
                      expandedNotes.includes(noteType) 
                        ? 'bg-[#5371AC] text-white' 
                        : 'bg-[#5371AC]/20 text-[#6882B6] hover:bg-[#5371AC]/40'
                    }`}
                  >
                    {expandedNotes.includes(noteType) ? '▼' : '▶'} {NOTE_TYPE_LABELS[noteType] || noteType}
                  </button>
                  {expandedNotes.includes(noteType) && (
                    <div className="mt-2 p-4 bg-[#5371AC]/15 rounded-xl text-[#D6DEF0] text-sm">
                      {currentNotes.filter(n => n.note_type === noteType).map((note, i) => (
                        <p key={i} className={i > 0 ? 'mt-2' : ''}>
                          {note.songTitle && isGroup && <span className="text-[#6882B6] font-bold">{note.songTitle}: </span>}
                          {note.note_content}
                        </p>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Mobile Bottom Button */}
        <div className="p-4 bg-black/80 border-t border-white/10">
          <button 
            onClick={() => setShowLyrics(false)}
            className="w-full py-3 rounded-xl font-bold bg-[#318160] hover:bg-[#3B9B73] text-white transition-colors"
          >
            Back to Display
          </button>
        </div>
      </div>

      {/* Desktop/TV Layout (two-column with sidebar) - show on xl screens (1280px+) */}
      <div className="hidden xl:flex min-h-screen">
        {/* Left Sidebar */}
        <div className="w-72 shrink-0 p-6 flex flex-col border-r border-white/10 bg-black/20">
          {/* Room Code */}
          <div className="bg-white/10 p-4 rounded-xl border border-white/10 mb-4 overflow-hidden">
            <div className="text-xs uppercase font-bold opacity-60 mb-1">Room Code</div>
            <div className="text-3xl font-black truncate">{roomCode}</div>
          </div>
          
          {/* Back Button */}
          <button 
            onClick={() => setShowLyrics(false)} 
            className="bg-white/10 hover:bg-white/20 px-4 py-3 rounded-xl text-lg font-bold transition-colors mb-4"
          >
            ← Back to Display
          </button>
          
          {/* Instruction Note Buttons */}
          {instructionTypes.length > 0 && (
            <div className="mb-4">
              <div className="text-xs uppercase font-bold opacity-40 mb-2">Instructions</div>
              {instructionTypes.map(noteType => (
                <button
                  key={noteType}
                  onClick={() => toggleNoteType(noteType)}
                  className={`w-full text-left px-4 py-3 rounded-xl font-bold transition-colors mb-2 ${
                    expandedNotes.includes(noteType) 
                      ? 'bg-[#C35522] text-white' 
                      : 'bg-[#C35522]/20 text-[#D45D25] hover:bg-[#C35522]/40'
                  }`}
                >
                  {NOTE_TYPE_LABELS[noteType] || noteType}
                </button>
              ))}
            </div>
          )}
          
          {/* Other Note Buttons */}
          {otherTypes.length > 0 && (
            <div className="mb-4">
              <div className="text-xs uppercase font-bold opacity-40 mb-2">More Info</div>
              {otherTypes.map(noteType => (
                <button
                  key={noteType}
                  onClick={() => toggleNoteType(noteType)}
                  className={`w-full text-left px-4 py-3 rounded-xl font-bold transition-colors mb-2 ${
                    expandedNotes.includes(noteType) 
                      ? 'bg-[#5371AC] text-white' 
                      : 'bg-[#5371AC]/20 text-[#6882B6] hover:bg-[#5371AC]/40'
                  }`}
                >
                  {NOTE_TYPE_LABELS[noteType] || noteType}
                </button>
              ))}
            </div>
          )}
        </div>
        
        {/* Right Main Content */}
        <div className="flex-1 flex flex-col overflow-hidden">
          {/* Header */}
          <div className="p-6 border-b border-white/10">
            <h1 className="text-4xl font-black mb-1" style={{ fontFamily: "'Gloria Hallelujah', cursive" }}>{currentSong.title}</h1>
            <div className="text-xl text-[#3B9B73]">
              Page {currentSong.page}{currentSong.old_page ? ` (${currentSong.old_page})` : ''}
            </div>
          </div>
          
          {/* Scrollable Content */}
          <div className="flex-1 overflow-y-auto p-6">
            {/* Group Instructions (if this is a group) */}
            {isGroup && groupInstructions && (
              <div className="mb-6 p-4 bg-[#318160]/15 rounded-xl border border-[#318160]/40">
                <div className="text-sm font-bold text-[#3B9B73] mb-2">Group Instructions</div>
                <p className="text-[#D4EDE1] text-lg whitespace-pre-wrap">{groupInstructions}</p>
              </div>
            )}
            
            {/* Expanded Instruction Notes (above lyrics) */}
            {instructionTypes.filter(t => expandedNotes.includes(t)).map(noteType => (
              <div key={noteType} className="mb-6 p-4 bg-[#C35522]/15 rounded-xl border border-[#C35522]/40">
                <div className="text-sm font-bold text-[#D45D25] mb-2">{NOTE_TYPE_LABELS[noteType]}</div>
                {currentNotes.filter(n => n.note_type === noteType).map((note, i) => (
                  <p key={i} className="text-[#F3DCC9] text-lg">
                    {note.songTitle && isGroup && <span className="text-[#D45D25] font-bold">{note.songTitle}: </span>}
                    {note.note_content}
                  </p>
                ))}
              </div>
            ))}
            
            {/* Lyrics */}
            <div className="text-center mb-8">
              {currentSong.lyrics_text ? (
                <div className="text-2xl tv:text-4xl leading-relaxed whitespace-pre-wrap text-left columns-2 gap-8 tv:gap-12">
                  {currentSong.lyrics_text}
                </div>
              ) : (
                <div className="text-[#838C95] py-8">
                  <div className="text-5xl mb-4"><i className="ti ti-file-text" aria-hidden="true"></i></div>
                  <div>No lyrics available for this song</div>
                </div>
              )}
              
              {/* Year(s) written */}
              {yearsWritten.length > 0 && (
                <div className="mt-8 text-lg text-[#838C95] italic">
                  {yearsWritten.length === 1 ? (
                    `Written: ${yearsWritten[0].year}`
                  ) : (
                    yearsWritten.map((y, i) => (
                      <span key={i}>{i > 0 && ' • '}{y.title}: {y.year}</span>
                    ))
                  )}
                </div>
              )}
            </div>
            
            {/* Expanded Other Notes (below lyrics) */}
            {otherTypes.filter(t => expandedNotes.includes(t)).map(noteType => (
              <div key={noteType} className="mb-6 p-4 bg-[#5371AC]/15 rounded-xl border border-[#5371AC]/40">
                <div className="text-sm font-bold text-[#6882B6] mb-2">{NOTE_TYPE_LABELS[noteType]}</div>
                {currentNotes.filter(n => n.note_type === noteType).map((note, i) => (
                  <p key={i} className="text-[#D6DEF0] text-lg">
                    {note.songTitle && isGroup && <span className="text-[#6882B6] font-bold">{note.songTitle}: </span>}
                    {note.note_content}
                  </p>
                ))}
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
    </>
  );
}

  // Display View - Main (TV Safe)
  if (view === 'display') {
    return (
      <>
      <Head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="true" />
        <link href="https://fonts.googleapis.com/css2?family=Gloria+Hallelujah&family=Atkinson+Hyperlegible:wght@400;700&display=swap" rel="stylesheet" />
      </Head>
      <div className={`min-h-screen ${isDark ? 'bg-[#0f172a]' : 'bg-[#f8fafc]'} text-white`} style={{ fontFamily: "'Atkinson Hyperlegible', sans-serif" }}>
        
        {/* Mobile Layout - stacked, no sidebar */}
        <div className="xl:hidden min-h-screen flex flex-col">
          {/* Mobile Header */}
          <div className="p-4 border-b border-white/10 flex items-center justify-between">
            <div className="bg-white/10 px-3 py-1 rounded-lg text-sm font-bold">{roomCode}</div>
            <button 
              onClick={() => setView('control')} 
              className="bg-white/10 hover:bg-white/20 px-4 py-2 rounded-lg text-sm font-bold transition-colors"
            >
              <i className="ti ti-device-mobile" aria-hidden="true"></i> Control
            </button>
          </div>
          
          {/* Mobile Content */}
          <div className="flex-1 p-4 flex flex-col justify-center">
            <h1 className="text-lg font-black mb-2 opacity-40 uppercase tracking-widest" style={{ fontFamily: "'Gloria Hallelujah', cursive" }}>Now Singing</h1>
            {currentSong ? (
              <div>
                <div className="text-2xl font-black mb-1 leading-tight" style={{ fontFamily: "'Gloria Hallelujah', cursive" }}>
                  {currentSong.title} {currentSong.has_lyrics && <i className="ti ti-file-text" title="Has lyrics" aria-label="Has lyrics" style={{ fontSize: '0.9em' }}></i>}
                </div>
                <div className="text-xl text-[#3B9B73] font-bold mb-4">
                  Page {currentSong.page} {currentSong.old_page && `(${currentSong.old_page})`}
                </div>
                
                {/* Mobile Buttons Row */}
                <div className="flex gap-2 flex-wrap mb-4">
                  {currentSong?.has_lyrics && (
                    <button 
                      onClick={() => setShowLyrics(true)}
                      className="bg-[#318160] hover:bg-[#3B9B73] px-4 py-2 rounded-lg text-sm font-bold transition-colors"
                    >
                      <i className="ti ti-file-text" aria-hidden="true"></i> Lyrics
                    </button>
                  )}
                  {/* Note buttons for mobile */}
                  {(() => {
                    const currentSongFull = getCurrentSongFull();
                    const songId = currentSongFull?.id;
                    if (!songId) return null;
                    const currentNotes = getNotesForSong(songId);
                    const availableNoteTypes = [...new Set(currentNotes.map(n => n.note_type))];
                    if (availableNoteTypes.length === 0) return null;
                    
                    return availableNoteTypes.map(noteType => (
                      <button
                        key={noteType}
                        onClick={() => toggleNoteType(noteType)}
                        className={`px-3 py-2 rounded-lg text-sm font-bold transition-colors ${
                          expandedNotes.includes(noteType) 
                            ? INSTRUCTION_TYPES.includes(noteType) ? 'bg-[#C35522] text-white' : 'bg-[#5371AC] text-white'
                            : INSTRUCTION_TYPES.includes(noteType) ? 'bg-[#C35522]/20 text-[#D45D25]' : 'bg-[#5371AC]/20 text-[#6882B6]'
                        }`}
                      >
                        {NOTE_TYPE_LABELS[noteType] || noteType}
                      </button>
                    ));
                  })()}
                </div>
                
                {/* Expanded notes for mobile */}
                {(() => {
                  const currentSongFull = getCurrentSongFull();
                  const songId = currentSongFull?.id;
                  if (!songId) return null;
                  const currentNotes = getNotesForSong(songId);
                  const expandedTypes = expandedNotes.filter(t => currentNotes.some(n => n.note_type === t));
                  if (expandedTypes.length === 0) return null;
                  
                  return (
                    <div className="space-y-3">
                      {expandedTypes.map(noteType => (
                        <div key={noteType} className={`p-3 rounded-xl border ${
                          INSTRUCTION_TYPES.includes(noteType) 
                            ? 'bg-[#C35522]/15 border-[#C35522]/40' 
                            : 'bg-[#5371AC]/15 border-[#5371AC]/40'
                        }`}>
                          <div className={`text-xs font-bold mb-1 ${
                            INSTRUCTION_TYPES.includes(noteType) ? 'text-[#D45D25]' : 'text-[#6882B6]'
                          }`}>{NOTE_TYPE_LABELS[noteType]}</div>
                          {getNotesByType(songId, noteType).map((note, i) => (
                            <p key={i} className={`text-sm ${
                              INSTRUCTION_TYPES.includes(noteType) ? 'text-[#F3DCC9]' : 'text-[#D6DEF0]'
                            }`}>{note.note_content}</p>
                          ))}
                        </div>
                      ))}
                    </div>
                  );
                })()}
              </div>
            ) : (
              <div className="text-xl opacity-30 italic">Pick a song to begin...</div>
            )}
          </div>
          
          {/* Mobile Queue */}
          {queue.length > 0 && (
            <div className="p-4 border-t border-white/10">
              <h2 className="text-sm font-bold mb-2 opacity-40" style={{ fontFamily: "'Gloria Hallelujah', cursive" }}>Up Next</h2>
              <div className="space-y-1">
                {queue.slice(0, 3).map((song, i) => (
                  <div key={song.id} className="flex justify-between items-center text-sm">
                    <div className="truncate min-w-0">
                      <span className="opacity-50 mr-2">{i+1}.</span>
                      {song.song_title}
                    </div>
                    <div className="text-[#3B9B73] shrink-0 ml-2">pg {song.song_page}</div>
                  </div>
                ))}
                {queue.length > 3 && (
                  <div className="text-xs opacity-40 italic">+ {queue.length - 3} more</div>
                )}
              </div>
            </div>
          )}
        </div>
        
        {/* Desktop/TV Layout - two columns with sidebar */}
        <div className="hidden xl:flex min-h-screen">
          {/* Left Sidebar - Controls & Options */}
          <div className="w-72 tv:w-80 shrink-0 p-4 tv:p-6 flex flex-col border-r border-white/10">
            {/* Room Code */}
            <div className="bg-white/10 p-4 tv:p-6 rounded-xl border border-white/10 mb-4">
              <div className="text-xs tv:text-sm uppercase font-bold opacity-60 mb-1">Room Code</div>
              <div className="text-2xl tv:text-4xl font-black">{roomCode}</div>
            </div>
            
            {/* Control Button */}
            <button 
              onClick={() => setView('control')} 
              className="bg-white/10 hover:bg-white/20 px-4 py-3 tv:py-4 rounded-xl text-base tv:text-xl font-bold transition-colors mb-4"
            >
              <i className="ti ti-device-mobile" aria-hidden="true"></i> Control
            </button>
            
            {/* Lyrics Button (when available) */}
            {currentSong?.has_lyrics && (
              <button 
                onClick={() => setShowLyrics(true)}
                className="bg-[#318160] hover:bg-[#3B9B73] px-4 py-3 tv:py-4 rounded-xl text-base tv:text-xl font-bold transition-colors mb-4"
              >
                <i className="ti ti-file-text" aria-hidden="true"></i> Lyrics
              </button>
            )}

            {/* Now Singing title/page moved back to the top of the main
                content area - see below. Sidebar placement violated a real
                reading convention (title should be at the top of what
                you're looking at, not in a side column). */}
            
            {/* Note Buttons (when song is playing) */}
            {currentSong && (() => {
              const currentSongFull = getCurrentSongFull();
              const songId = currentSongFull?.id;
              if (!songId) return null;
              const currentNotes = getNotesForSong(songId);
              const availableNoteTypes = [...new Set(currentNotes.map(n => n.note_type))];
              const instructionTypes = availableNoteTypes.filter(t => INSTRUCTION_TYPES.includes(t));
              const otherTypes = availableNoteTypes.filter(t => !INSTRUCTION_TYPES.includes(t));
              
              if (availableNoteTypes.length === 0) return null;
              
              return (
                <>
                  {instructionTypes.length > 0 && (
                    <div className="mb-4">
                      <div className="text-[10px] tv:text-xs uppercase font-bold opacity-40 mb-2">Instructions</div>
                      {instructionTypes.map(noteType => (
                        <button
                          key={noteType}
                          onClick={() => toggleNoteType(noteType)}
                          className={`w-full text-left px-3 py-2 tv:px-4 tv:py-3 rounded-xl text-sm tv:text-base font-bold transition-colors mb-2 ${
                            expandedNotes.includes(noteType) 
                              ? 'bg-[#C35522] text-white' 
                              : 'bg-[#C35522]/20 text-[#D45D25] hover:bg-[#C35522]/40'
                          }`}
                        >
                          {NOTE_TYPE_LABELS[noteType] || noteType}
                        </button>
                      ))}
                    </div>
                  )}
                  {otherTypes.length > 0 && (
                    <div className="mb-4">
                      <div className="text-[10px] tv:text-xs uppercase font-bold opacity-40 mb-2">More Info</div>
                      {otherTypes.map(noteType => (
                        <button
                          key={noteType}
                          onClick={() => toggleNoteType(noteType)}
                          className={`w-full text-left px-3 py-2 tv:px-4 tv:py-3 rounded-xl text-sm tv:text-base font-bold transition-colors mb-2 ${
                            expandedNotes.includes(noteType) 
                              ? 'bg-[#5371AC] text-white' 
                              : 'bg-[#5371AC]/20 text-[#6882B6] hover:bg-[#5371AC]/40'
                          }`}
                        >
                          {NOTE_TYPE_LABELS[noteType] || noteType}
                        </button>
                      ))}
                    </div>
                  )}
                </>
              );
            })()}
          </div>
          
          {/* Right Main Content - Now Singing & Queue.
              Restructured so Up Next always keeps its natural space and is
              never pushed off-screen by a long song's lyrics: Now Singing is
              its own flex-1 region that clips ITS OWN overflow (long lyrics
              can run out of room and that's fine - see the columns below),
              while Up Next sits outside that region at its natural height,
              so it always renders. */}
          <div className="flex-1 flex flex-col p-6 tv:p-12 min-h-0 items-center">

            {/* Now Singing Section - takes remaining space, clips its own
                overflow rather than pushing Up Next out of view */}
            <div className="w-full max-w-4xl flex-1 min-h-0 overflow-hidden flex flex-col justify-center">
              <div className="mb-8">
                {/* Now Singing title/page - three columns, using the width
                    of the screen instead of stacking vertically, so each
                    piece can be bigger while the box takes up less height
                    overall (more room left for lyrics + Up Next below). */}
                {currentSong ? (
                  <div className="animate-in fade-in slide-in-from-bottom-4 duration-700">
                    <div
                      className="w-full mb-4 px-4 py-3 rounded-xl relative flex items-center gap-4 tv:gap-6"
                      style={{ background: 'rgba(226,232,245,0.08)', border: '1px solid rgba(226,232,245,0.35)', boxShadow: '0 0 16px rgba(226,232,245,0.35)' }}
                    >
                      <span style={{ fontSize: '14px', position: 'absolute', top: '-7px', right: '4px' }} aria-hidden="true"><i className="ti ti-sparkles"></i></span>
                      <div className="text-sm tv:text-lg uppercase font-bold opacity-70 shrink-0" style={{ color: '#E2E8F5', fontFamily: "'Gloria Hallelujah', cursive" }}>Now Singing</div>
                      <div className="text-2xl tv:text-5xl font-black leading-tight flex-1 min-w-0 truncate" style={{ color: '#E2E8F5', fontFamily: "'Gloria Hallelujah', cursive" }}>
                        {currentSong.title} {currentSong.has_lyrics && <i className="ti ti-file-text" title="Has lyrics" aria-label="Has lyrics" style={{ fontSize: '0.9em' }}></i>}
                      </div>
                      <div className="text-lg tv:text-3xl font-bold shrink-0" style={{ color: '#3B9B73' }}>
                        Page {currentSong.page} {currentSong.old_page && `(${currentSong.old_page})`}
                      </div>
                    </div>

                  {/* Show expanded instruction notes on TV */}
                  {(() => {
                    const currentSongFull = getCurrentSongFull();
                    const songId = currentSongFull?.id;
                    if (!songId) return null;
                    const instructionTypes = [...new Set(getNotesForSong(songId).map(n => n.note_type))].filter(t => INSTRUCTION_TYPES.includes(t));
                    const expandedInstructions = instructionTypes.filter(t => expandedNotes.includes(t));
                    if (expandedInstructions.length === 0) return null;
                    
                    return (
                      <div className="mt-6 space-y-4">
                        {expandedInstructions.map(noteType => (
                          <div key={noteType} className="p-4 bg-[#C35522]/15 rounded-xl border border-[#C35522]/40 text-left">
                            <div className="text-sm font-bold text-[#D45D25] mb-2">{NOTE_TYPE_LABELS[noteType]}</div>
                            {getNotesByType(songId, noteType).map((note, i) => (
                              <p key={i} className="text-[#F3DCC9] text-xl tv:text-2xl">{note.note_content}</p>
                            ))}
                          </div>
                        ))}
                      </div>
                    );
                  })()}

                  {showLyricsOnTV && currentSong.lyrics_text && (
                    <>
                      {/* Bigger than before, and flows into two columns so a
                          wide TV screen is actually put to use instead of
                          running straight down. Longer songs may still not
                          fully fit in the space available above Up Next -
                          that's an acceptable, deliberate tradeoff rather
                          than trying to force every song's full lyrics to
                          always be visible. */}
                      <div className="mt-8 text-2xl tv:text-4xl leading-relaxed text-[#e2e8f0] max-w-4xl whitespace-pre-wrap columns-2 gap-8 tv:gap-12">
                        {currentSong.lyrics_text}
                      </div>
                      {/* Year written */}
                      {(() => {
                        const currentSongFull = getCurrentSongFull();
                        if (currentSongFull?.year_written) {
                          return (
                            <div className="mt-6 text-lg tv:text-xl text-[#838C95] italic">
                              Written: {currentSongFull.year_written}
                            </div>
                          );
                        }
                        return null;
                      })()}
                    </>
                  )}

                  {/* Show expanded other notes on TV (below lyrics if showing, otherwise below title) */}
                  {(() => {
                    const currentSongFull = getCurrentSongFull();
                    const songId = currentSongFull?.id;
                    if (!songId) return null;
                    const otherTypes = [...new Set(getNotesForSong(songId).map(n => n.note_type))].filter(t => !INSTRUCTION_TYPES.includes(t));
                    const expandedOther = otherTypes.filter(t => expandedNotes.includes(t));
                    if (expandedOther.length === 0) return null;
                    
                    return (
                      <div className="mt-6 space-y-4">
                        {expandedOther.map(noteType => (
                          <div key={noteType} className="p-4 bg-[#5371AC]/15 rounded-xl border border-[#5371AC]/40 text-left">
                            <div className="text-sm font-bold text-[#6882B6] mb-2">{NOTE_TYPE_LABELS[noteType]}</div>
                            {getNotesByType(songId, noteType).map((note, i) => (
                              <p key={i} className="text-[#D6DEF0] text-xl tv:text-2xl">{note.note_content}</p>
                            ))}
                          </div>
                        ))}
                      </div>
                    );
                  })()}
                </div>
              ) : (
                <div className="text-3xl tv:text-5xl opacity-30 italic">Pick a song to begin...</div>
              )}
            </div>
            </div>
            {/* ^ closes the Now Singing flex-1 clipping region - everything
                below this point (Up Next) is a sibling with its own natural
                height, guaranteed to render regardless of how much space
                Now Singing's lyrics did or didn't need. */}

            {/* Up Next Queue - always gets its natural space, never clipped */}
            {queue.length > 0 && (
              <div className="pt-6 border-t border-white/10 w-full max-w-4xl shrink-0">
                <h2 className="text-2xl tv:text-4xl font-bold mb-4 opacity-40" style={{ fontFamily: "'Gloria Hallelujah', cursive" }}>Up Next</h2>
                <div className="space-y-3">
                  {queue.slice(0, 5).map((song, i) => (
                    <div key={song.id} className="flex justify-between items-start text-2xl tv:text-4xl font-medium gap-4">
                      <div className="truncate min-w-0">
                        <span className="opacity-50 mr-3">{i+1}.</span>
                        {song.song_title} {song.has_lyrics && <i className="ti ti-file-text" title="Has lyrics" aria-label="Has lyrics" style={{ fontSize: '0.9em' }}></i>}
                      </div>
                      <div className="text-[#3B9B73] shrink-0 text-right">Page {song.song_page}</div>
                    </div>
                  ))}
                  {queue.length > 5 && (
                    <div className="text-xl opacity-40 italic mt-2">+ {queue.length - 5} more songs</div>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </>
    );
  }

  // Control View
  return (
    <>
      <Head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="true" />
        <link href="https://fonts.googleapis.com/css2?family=Gloria+Hallelujah&family=Atkinson+Hyperlegible:wght@400;700&display=swap" rel="stylesheet" />
      </Head>
    <div className={`min-h-screen p-2 sm:p-4 pb-20 ${isDark ? 'bg-slate-950 text-white' : 'bg-[#318160]/5 text-[#0f172a]'}`} style={{ fontFamily: "'Atkinson Hyperlegible', sans-serif" }}>
      
      {/* Group Prompt Modal */}
      {groupPrompt && (
        <div className="fixed inset-0 bg-black/70 flex items-center justify-center z-50 p-4">
          <div className={`max-w-md w-full rounded-2xl p-6 ${isDark ? 'bg-slate-900' : 'bg-white'}`}>
            <h3 className="text-xl font-bold mb-2">Add to Queue</h3>
            <p className="text-sm opacity-70 mb-4">
              "{groupPrompt.song.title}" is part of {groupPrompt.groups.length === 1 ? 'a song group' : 'multiple song groups'}. 
              How would you like to add it?
            </p>
            
            <div className="space-y-3">
              {/* Option: Add just this song */}
              <button
                onClick={() => handleGroupPromptChoice('song')}
                className={`w-full p-4 rounded-xl text-left border-2 transition-colors ${isDark ? 'border-[#838C95]/30 hover:border-[#838C95]/35' : 'border-[#838C95]/25 hover:border-[#838C95]/40'}`}
              >
                <div className="font-bold">Just this song</div>
                <div className="text-sm opacity-60">{groupPrompt.song.title} • Page {getSongPage(groupPrompt.song.id).page || 'N/A'}</div>
              </button>
              
              {/* Option: Add as group(s) */}
              {groupPrompt.groups.map(group => {
                const pageInfo = getGroupPage(group.id);
                const members = getGroupMembers(group.id);
                return (
                  <button
                    key={group.id}
                    onClick={() => handleGroupPromptChoice('group', group)}
                    className="w-full p-4 rounded-xl text-left border-2 border-[#318160] bg-[#318160]/10 hover:bg-[#318160]/20 transition-colors"
                  >
                    <div className="font-bold text-[#318160]">{group.group_name}</div>
                    <div className="text-sm opacity-60">
                      Page {pageInfo?.page || 'N/A'} • {members.length} songs
                    </div>
                    <div className="text-xs opacity-50 mt-1">
                      {members.map(m => allSongs.find(s => s.id === m.song_id)?.title).filter(Boolean).join(', ')}
                    </div>
                  </button>
                );
              })}
            </div>
            
            <button
              onClick={() => setGroupPrompt(null)}
              className="w-full mt-4 py-2 text-sm opacity-60 hover:opacity-100"
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {/* Auth Modal */}
      {showAuthModal && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
          <div className={`rounded-2xl p-6 w-full max-w-sm ${isDark ? 'bg-slate-900' : 'bg-white'}`}>
            <div className="flex justify-between items-center mb-4">
              <h2 className={`text-xl font-bold ${isDark ? 'text-white' : 'text-[#0f172a]'}`}>
                {authMode === 'signup' ? 'Create Account' : authMode === 'magic' ? 'Magic Link' : 'Sign In'}
              </h2>
              <button onClick={() => { setShowAuthModal(false); resetAuthForm(); }} className="text-[#838C95] hover:text-[#6E7881] text-2xl">&times;</button>
            </div>
            
            {authError && <div className="bg-[#C35522]/10 text-[#C35522] p-3 rounded-lg mb-4 text-sm">{authError}</div>}
            {authMessage && <div className="bg-[#318160]/10 text-[#318160] p-3 rounded-lg mb-4 text-sm">{authMessage}</div>}
            
            <div className="space-y-3">
              {authMode === 'signup' && (
                <input
                  type="text"
                  placeholder="Display Name"
                  value={authDisplayName}
                  onChange={(e) => setAuthDisplayName(e.target.value)}
                  className={`w-full border rounded-lg px-4 py-3 outline-none focus:ring-2 focus:ring-[#318160] ${isDark ? 'bg-slate-800 border-[#838C95]/30 text-white' : 'bg-white border-[#838C95]/25'}`}
                />
              )}
              <input
                type="email"
                placeholder="Email"
                value={authEmail}
                onChange={(e) => setAuthEmail(e.target.value)}
                className={`w-full border rounded-lg px-4 py-3 outline-none focus:ring-2 focus:ring-[#318160] ${isDark ? 'bg-slate-800 border-[#838C95]/30 text-white' : 'bg-white border-[#838C95]/25'}`}
              />
              {authMode !== 'magic' && (
                <input
                  type="password"
                  placeholder="Password"
                  value={authPassword}
                  onChange={(e) => setAuthPassword(e.target.value)}
                  className={`w-full border rounded-lg px-4 py-3 outline-none focus:ring-2 focus:ring-[#318160] ${isDark ? 'bg-slate-800 border-[#838C95]/30 text-white' : 'bg-white border-[#838C95]/25'}`}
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
                    <button onClick={() => { setAuthMode('signup'); setAuthError(''); }} className="text-[#318160] hover:underline">Need an account? Sign up</button>
                    <button onClick={() => { setAuthMode('magic'); setAuthError(''); }} className="text-[#5371AC] hover:underline">Use magic link instead</button>
                  </>
                )}
                {authMode === 'signup' && (
                  <button onClick={() => { setAuthMode('login'); setAuthError(''); }} className="text-[#318160] hover:underline">Already have an account? Sign in</button>
                )}
                {authMode === 'magic' && (
                  <button onClick={() => { setAuthMode('login'); setAuthError(''); }} className="text-[#318160] hover:underline">Use password instead</button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
      
      <div className="max-w-4xl mx-auto space-y-4">
        
        {/* Header Section */}
        <div className={`rounded-3xl shadow-xl p-6 ${isDark ? 'bg-slate-900 border border-[#838C95]/20' : 'bg-white border border-[#318160]/20'}`}>
          <div className="flex justify-between items-center mb-6">
            <h1 className="text-xl font-black tracking-tight" style={{ fontFamily: "'Gloria Hallelujah', cursive" }}><iconify-icon icon="streamline-freehand:music-note-1" style={{ fontSize: '1em', verticalAlign: '-0.1em' }} aria-hidden="true"></iconify-icon> Tajar's Songbook</h1>
            <div className="flex items-center gap-2">
              {/* User status */}
              {user ? (
                <span className={`text-xs ${isDark ? 'text-[#838C95]' : 'text-[#838C95]'}`}>
                  {userProfile?.display_name || user.email?.split('@')[0]}
                </span>
              ) : (
                <button 
                  onClick={() => setShowAuthModal(true)}
                  className="px-3 py-2 rounded-xl font-bold text-sm bg-[#318160] text-white hover:bg-[#3B9B73]"
                >
                  Sign in
                </button>
              )}
              <button onClick={() => setView('display')} className="bg-[#318160] px-4 py-2 rounded-xl text-white font-bold text-sm"><i className="ti ti-device-tv" aria-hidden="true"></i> Display View</button>
            </div>
          </div>
          <div className={`p-4 rounded-2xl mb-4 border-2 ${isDark ? 'bg-[#318160]/20 border-[#318160]/50' : 'bg-[#318160]/5 border-[#318160]/20'}`}>
             <div className="text-[10px] font-black uppercase opacity-60 mb-1">Room Code</div>
             <div className="flex justify-between items-center">
               <span className="text-3xl font-black tracking-tighter">{roomCode}</span>
               <div className="flex gap-2">
                 <button onClick={copyRoomCode} className="text-xs font-bold opacity-70 hover:opacity-100">{copied ? 'Copied!' : 'Copy'}</button>
                 <button onClick={() => router.push('/')} className="text-xs font-bold text-[#D45D25] opacity-70 hover:opacity-100">Exit</button>
               </div>
             </div>
          </div>
          {currentSong && (
            <div className={`p-4 rounded-2xl border-2 ${isDark ? 'bg-[#5371AC]/20/20 border-[#5371AC]/50' : 'bg-[#5371AC]/5 border-[#5371AC]/20'}`}>
              <div className="text-[10px] font-black uppercase opacity-60 mb-1">Now Singing</div>
              <div className="text-xl font-bold mb-2">{currentSong.title} {currentSong.has_lyrics && <i className="ti ti-file-text" title="Has lyrics" aria-label="Has lyrics" style={{ fontSize: '0.9em' }}></i>}</div>
              {currentSong.has_lyrics && (
                <button 
                  onClick={async () => {
                    const newValue = !showLyricsOnTV;
                    setShowLyricsOnTV(newValue);
                    await updateRoom({ show_lyrics_on_tv: newValue });
                  }}
                  className={`w-full py-2 rounded-xl font-bold text-sm transition-colors border ${showLyricsOnTV ? 'bg-[#5371AC] text-white border-[#5371AC]' : 'bg-transparent border-[#838C95]/40 opacity-60'}`}
                >
                  <><i className="ti ti-file-text" aria-hidden="true"></i> {showLyricsOnTV ? 'Lyrics on TV: ON' : 'Lyrics on TV: OFF'}</>
                </button>
              )}
            </div>
          )}
        </div>

        {/* Queue */}
        <div className={`rounded-3xl shadow-lg p-6 ${isDark ? 'bg-slate-900' : 'bg-white'}`}>
          <button 
            onClick={() => setShowQueue(!showQueue)}
            className="w-full flex justify-between items-center"
          >
            <h2 className="font-black text-lg" style={{ fontFamily: "'Gloria Hallelujah', cursive" }}><i className="ti ti-users" aria-hidden="true"></i> Up Next ({queue.length})</h2>
            <span className="text-xl opacity-50">{showQueue ? '▼' : '▶'}</span>
          </button>
          {showQueue && (
            <div className="space-y-3 mt-4">
              {queue.map(song => (
                <div key={song.id} className={`flex items-center gap-3 p-3 rounded-2xl border ${isDark ? 'bg-slate-800 border-[#838C95]/30' : 'bg-slate-50 border-[#838C95]/20'}`}>
                  <div className="flex flex-col gap-1">
                    <button onClick={() => moveInQueue(song, -1)} className="opacity-40 hover:opacity-100">▲</button>
                    <button onClick={() => moveInQueue(song, 1)} className="opacity-40 hover:opacity-100">▼</button>
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="font-bold truncate text-sm flex items-center gap-1">
                      {song.song_title} {song.has_lyrics && <i className="ti ti-file-text" title="Has lyrics" aria-label="Has lyrics" style={{ fontSize: '0.9em' }}></i>}
                    </div>
                    <div className="text-[10px] opacity-60 uppercase font-black tracking-wide">P.{song.song_page} • {song.requester}</div>
                  </div>
                  <div className="flex gap-2">
                    <button onClick={() => playSong(song)} className="bg-[#318160] text-white px-3 py-1.5 rounded-lg text-xs font-bold">Play</button>
                    <button onClick={() => removeFromQueue(song.id)} className="text-xl px-1 opacity-30 hover:opacity-100 hover:text-[#D45D25] transition-all" aria-label="Remove from queue"><i className="ti ti-trash" aria-hidden="true"></i></button>
                  </div>
                </div>
              ))}
              {queue.length === 0 && <div className="text-center py-6 opacity-30 text-sm italic">The queue is currently empty</div>}
            </div>
          )}
        </div>

        {/* Filters */}
        <div className={`rounded-3xl shadow-lg p-6 ${isDark ? 'bg-slate-900' : 'bg-white'}`}>
          <button 
            onClick={() => setShowSectionFilter(!showSectionFilter)}
            className="w-full flex justify-between items-center"
          >
            <h2 className="font-black text-lg" style={{ fontFamily: "'Gloria Hallelujah', cursive" }}><i className="ti ti-filter" aria-hidden="true"></i> Filters</h2>
            <div className="flex items-center gap-3">
              {!showSectionFilter && (
                <span className="text-xs opacity-50">
                  {selectedSections.length === availableSections.length 
                    ? 'All sections' 
                    : `${selectedSections.length} sections`}
                  {songbookIds.length > 0 && ` • ${songbookIds.length} songbook${songbookIds.length !== 1 ? 's' : ''}`}
                  {includeTagIds.length > 0 && ` • +${includeTagIds.length} tags (${includeMode === 'all' ? 'all' : 'any'})`}
                  {excludeTagIds.length > 0 && ` • -${excludeTagIds.length} excluded`}
                  {personalTagValues.length > 0 && ` • ${personalTagValues.length} my tags`}
                  {excludePersonalTagValues.length > 0 && ` • -${excludePersonalTagValues.length} my tags excluded`}
                  {statusFilter.length > 0 && ` • ${statusFilter.length} my songs`}
                  {excludeStatusFilter.length > 0 && ` • -${excludeStatusFilter.length} my songs excluded`}
                </span>
              )}
              <span className="text-xl opacity-50">{showSectionFilter ? '▼' : '▶'}</span>
            </div>
          </button>
          
          {!showSectionFilter && (
            <p className="text-xs opacity-40 mt-2">Filters apply to random song generation and song search</p>
          )}
          
          {showSectionFilter && (
            <div className="mt-6 space-y-6 animate-in fade-in slide-in-from-top-2 duration-300">
              <p className="text-xs opacity-50 -mt-2">These filters apply to both random song generation and song search below</p>

              {/* Songbook Filter - only shown if there's more than one populated songbook to choose from */}
              {filterableSongbooks.length > 1 && (
                <div>
                  <div className="flex justify-between items-center mb-2">
                    <span className="text-xs font-bold uppercase tracking-wider opacity-60">Songbook{songbookIds.length > 0 ? ` (${songbookIds.length})` : ''}</span>
                    {songbookIds.length > 0 && (
                      <button onClick={() => setSongbookIds([])} className="text-xs text-[#838C95] hover:text-[#838C95]">Clear</button>
                    )}
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {filterableSongbooks.map(sb => {
                      const isSelected = songbookIds.includes(sb.id);
                      return (
                        <button
                          key={sb.id}
                          onClick={() => setSongbookIds(prev => toggleInArray(prev, sb.id))}
                          className={`px-3 py-2 rounded-full text-sm font-bold transition-all active:scale-95 ${
                            isSelected ? 'bg-[#5371AC] text-white' : isDark ? 'bg-slate-800 text-[#838C95] hover:bg-slate-700' : 'bg-slate-100 text-[#6E7881] hover:bg-slate-200'
                          }`}
                        >
                          {isSelected ? <><i className="ti ti-check" style={{ fontSize: '0.9em' }} aria-hidden="true"></i> </> : null}{sb.name}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Section Filters */}
              <div>
                <div className="flex gap-2 mb-4">
                  <button 
                      onClick={() => setSelectedSections(availableSections.map(s => s.id))} 
                      className={`flex-1 py-2.5 rounded-xl text-xs font-black uppercase tracking-widest border transition-all active:scale-95 ${isDark ? 'bg-slate-800 border-[#838C95]/30 hover:bg-slate-700' : 'bg-slate-100 border-[#838C95]/25 hover:bg-slate-200'}`}
                  >
                      Select All
                  </button>
                  <button 
                      onClick={() => setSelectedSections([])} 
                      className={`flex-1 py-2.5 rounded-xl text-xs font-black uppercase tracking-widest border transition-all active:scale-95 ${isDark ? 'bg-slate-800 border-[#838C95]/30 hover:bg-slate-700' : 'bg-slate-100 border-[#838C95]/25 hover:bg-slate-200'}`}
                  >
                      Clear All
                  </button>
                </div>
                {songbookIds.length === 0 && (
                  <p className="text-xs opacity-50">Select a songbook above to see its sections.</p>
                )}
                {songbookIds.length > 1 ? (
                  songbookIds.map(sbId => {
                    const sb = filterableSongbooks.find(b => b.id === sbId);
                    const theseSections = availableSections.filter(s2 => s2.songbook_id === sbId);
                    if (theseSections.length === 0) return null;
                    return (
                      <div key={sbId} className="mb-3">
                        <div className="text-xs opacity-50 mb-1">{sb?.name}</div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-4 gap-y-2">
                          {theseSections.map(s2 => (
                            <label key={s2.id} className="flex items-center gap-3 p-2 hover:bg-black/5 rounded-lg cursor-pointer transition-colors border border-transparent hover:border-black/5">
                              <input type="checkbox" className="w-5 h-5 rounded border-[#838C95]/40 accent-[#5371AC]" checked={selectedSections.includes(s2.id)} onChange={() => toggleSection(s2.id)} />
                              <span className="text-xs font-medium leading-tight">{sectionLabel(s2)}</span>
                            </label>
                          ))}
                        </div>
                      </div>
                    );
                  })
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-4 gap-y-2">
                    {availableSections.map(s2 => (
                      <label key={s2.id} className="flex items-center gap-3 p-2 hover:bg-black/5 rounded-lg cursor-pointer transition-colors border border-transparent hover:border-black/5">
                        <input type="checkbox" className="w-5 h-5 rounded border-[#838C95]/40 accent-[#5371AC]" checked={selectedSections.includes(s2.id)} onChange={() => toggleSection(s2.id)} />
                        <span className="text-xs font-medium leading-tight">{sectionLabel(s2)}</span>
                      </label>
                    ))}
                  </div>
                )}
              </div>

              {/* Tag Filters - Only show if tags exist */}
              {tags.length > 0 && (
                <>
                  {/* Also Include Tags */}
                  <div>
                    <div className="flex justify-between items-center mb-2">
                      <span className="text-xs font-bold uppercase tracking-wider opacity-60">
                        <span className="hidden sm:inline">Also Include (even if section not selected)</span>
                        <span className="sm:hidden">Also Include</span>
                      </span>
                      <div className="flex items-center gap-3">
                        {includeTagIds.length > 1 && (
                          <div className="flex rounded-full overflow-hidden border border-[#838C95]/35 text-[10px] font-black uppercase">
                            <button
                              onClick={() => setIncludeMode('any')}
                              className={`px-2 py-1 ${includeMode === 'any' ? 'bg-[#318160] text-white' : isDark ? 'bg-slate-800 text-[#838C95]' : 'bg-slate-100 text-[#838C95]'}`}
                              title="Song matches if it has ANY of the selected tags"
                            >Any</button>
                            <button
                              onClick={() => setIncludeMode('all')}
                              className={`px-2 py-1 ${includeMode === 'all' ? 'bg-[#318160] text-white' : isDark ? 'bg-slate-800 text-[#838C95]' : 'bg-slate-100 text-[#838C95]'}`}
                              title="Song matches only if it has ALL of the selected tags"
                            >All</button>
                          </div>
                        )}
                        {includeTagIds.length > 0 && (
                          <button onClick={() => setIncludeTagIds([])} className="text-xs text-[#838C95] hover:text-[#838C95]">Clear</button>
                        )}
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {tags.map(tag => {
                        const isSelected = includeTagIds.includes(tag.id);
                        return (
                          <button
                            key={tag.id}
                            onClick={() => setIncludeTagIds(prev => 
                              isSelected ? prev.filter(id => id !== tag.id) : [...prev, tag.id]
                            )}
                            className={`px-3 py-2 rounded-full text-sm font-bold transition-all active:scale-95 ${
                              isSelected 
                                ? 'bg-[#318160] text-white' 
                                : isDark 
                                  ? 'bg-slate-800 text-[#838C95] hover:bg-slate-700' 
                                  : 'bg-slate-100 text-[#6E7881] hover:bg-slate-200'
                            }`}
                          >
                            {isSelected ? <><i className="ti ti-check" style={{ fontSize: '0.9em' }} aria-hidden="true"></i> </> : <><i className="ti ti-plus" style={{ fontSize: '0.9em' }} aria-hidden="true"></i> </>}{tag.name}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Exclude Tags */}
                  <div>
                    <div className="flex justify-between items-center mb-2">
                      <span className="text-xs font-bold uppercase tracking-wider opacity-60">
                        <span className="hidden sm:inline">Exclude (even if section selected)</span>
                        <span className="sm:hidden">Exclude</span>
                      </span>
                      {excludeTagIds.length > 0 && (
                        <button onClick={() => setExcludeTagIds([])} className="text-xs text-[#838C95] hover:text-[#838C95]">Clear</button>
                      )}
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {tags.map(tag => {
                        const isSelected = excludeTagIds.includes(tag.id);
                        return (
                          <button
                            key={tag.id}
                            onClick={() => setExcludeTagIds(prev => 
                              isSelected ? prev.filter(id => id !== tag.id) : [...prev, tag.id]
                            )}
                            className={`px-3 py-2 rounded-full text-sm font-bold transition-all active:scale-95 ${
                              isSelected 
                                ? 'bg-[#C35522] text-white' 
                                : isDark 
                                  ? 'bg-slate-800 text-[#838C95] hover:bg-slate-700' 
                                  : 'bg-slate-100 text-[#6E7881] hover:bg-slate-200'
                            }`}
                          >
                            {isSelected ? <><i className="ti ti-x" style={{ fontSize: '0.9em' }} aria-hidden="true"></i> </> : <><i className="ti ti-minus" style={{ fontSize: '0.9em' }} aria-hidden="true"></i> </>}{tag.name}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </>
              )}

              {/* Personal Tags - only shown if logged in and has used any */}
              {user && allPersonalTags.length > 0 && (
                <div>
                  <div className="flex justify-between items-center mb-2">
                    <span className="text-xs font-bold uppercase tracking-wider opacity-60">My Tags</span>
                    {personalTagValues.length > 0 && (
                      <button onClick={() => setPersonalTagValues([])} className="text-xs text-[#838C95] hover:text-[#838C95]">Clear</button>
                    )}
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {allPersonalTags.map(tag => {
                      const isSelected = personalTagValues.includes(tag);
                      return (
                        <button
                          key={tag}
                          onClick={() => setPersonalTagValues(prev => toggleInArray(prev, tag))}
                          className={`px-3 py-2 rounded-full text-sm font-bold transition-all active:scale-95 ${
                            isSelected ? 'bg-purple-600 text-white' : isDark ? 'bg-slate-800 text-[#838C95] hover:bg-slate-700' : 'bg-slate-100 text-[#6E7881] hover:bg-slate-200'
                          }`}
                        >
                          {isSelected ? <><i className="ti ti-check" style={{ fontSize: '0.9em' }} aria-hidden="true"></i> </> : <><i className="ti ti-plus" style={{ fontSize: '0.9em' }} aria-hidden="true"></i> </>}{tag}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Exclude My Tags */}
              {user && allPersonalTags.length > 0 && (
                <div>
                  <div className="flex justify-between items-center mb-2">
                    <span className="text-xs font-bold uppercase tracking-wider opacity-60">Exclude My Tags</span>
                    {excludePersonalTagValues.length > 0 && (
                      <button onClick={() => setExcludePersonalTagValues([])} className="text-xs text-[#838C95] hover:text-[#838C95]">Clear</button>
                    )}
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {allPersonalTags.map(tag => {
                      const isSelected = excludePersonalTagValues.includes(tag);
                      return (
                        <button
                          key={tag}
                          onClick={() => setExcludePersonalTagValues(prev => toggleInArray(prev, tag))}
                          className={`px-3 py-2 rounded-full text-sm font-bold transition-all active:scale-95 ${
                            isSelected ? 'bg-[#C35522] text-white' : isDark ? 'bg-slate-800 text-[#838C95] hover:bg-slate-700' : 'bg-slate-100 text-[#6E7881] hover:bg-slate-200'
                          }`}
                        >
                          {isSelected ? <><i className="ti ti-x" style={{ fontSize: '0.9em' }} aria-hidden="true"></i> </> : <><i className="ti ti-minus" style={{ fontSize: '0.9em' }} aria-hidden="true"></i> </>}{tag}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* My Songs (favorite/dislike/known/want-to-learn/etc) */}
              {user && statusOptions.length > 0 && (
                <div>
                  <div className="flex justify-between items-center mb-2">
                    <span className="text-xs font-bold uppercase tracking-wider opacity-60">My Songs</span>
                    {statusFilter.length > 0 && (
                      <button onClick={() => setStatusFilter([])} className="text-xs text-[#838C95] hover:text-[#838C95]">Clear</button>
                    )}
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {statusOptions.map(opt => {
                      const isSelected = statusFilter.includes(opt.value_key);
                      return (
                        <button
                          key={opt.value_key}
                          onClick={() => setStatusFilter(prev => toggleInArray(prev, opt.value_key))}
                          className={`px-3 py-2 rounded-full text-sm font-bold transition-all active:scale-95 ${
                            isSelected ? 'bg-purple-600 text-white' : isDark ? 'bg-slate-800 text-[#838C95] hover:bg-slate-700' : 'bg-slate-100 text-[#6E7881] hover:bg-slate-200'
                          }`}
                        >
                          {isSelected ? <><i className="ti ti-check" style={{ fontSize: '0.9em' }} aria-hidden="true"></i> </> : null}{opt.icon ? `${opt.icon} ` : ''}{opt.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Exclude My Songs */}
              {user && statusOptions.length > 0 && (
                <div>
                  <div className="flex justify-between items-center mb-2">
                    <span className="text-xs font-bold uppercase tracking-wider opacity-60">Exclude My Songs</span>
                    {excludeStatusFilter.length > 0 && (
                      <button onClick={() => setExcludeStatusFilter([])} className="text-xs text-[#838C95] hover:text-[#838C95]">Clear</button>
                    )}
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {statusOptions.map(opt => {
                      const isSelected = excludeStatusFilter.includes(opt.value_key);
                      return (
                        <button
                          key={opt.value_key}
                          onClick={() => setExcludeStatusFilter(prev => toggleInArray(prev, opt.value_key))}
                          className={`px-3 py-2 rounded-full text-sm font-bold transition-all active:scale-95 ${
                            isSelected ? 'bg-[#C35522] text-white' : isDark ? 'bg-slate-800 text-[#838C95] hover:bg-slate-700' : 'bg-slate-100 text-[#6E7881] hover:bg-slate-200'
                          }`}
                        >
                          {isSelected ? <><i className="ti ti-x" style={{ fontSize: '0.9em' }} aria-hidden="true"></i> </> : <><i className="ti ti-minus" style={{ fontSize: '0.9em' }} aria-hidden="true"></i> </>}{opt.icon ? `${opt.icon} ` : ''}{opt.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Random Song */}
        <div className={`rounded-3xl shadow-lg p-6 ${isDark ? 'bg-slate-900' : 'bg-white'}`}>
          <button 
            onClick={generateRandomSong} 
            className="w-full bg-[#5371AC] text-white py-4 rounded-2xl font-black text-lg shadow-lg shadow-[#5371AC]/20 active:scale-[0.98] transition-all"
          >
            <i className="ti ti-dice-5" aria-hidden="true"></i> Pick Random Song
          </button>
        </div>

        {/* History (Sung Songs) */}
        {sungSongs.length > 0 && (
          <div className={`rounded-3xl shadow-lg p-6 ${isDark ? 'bg-slate-900' : 'bg-white'}`}>
            <h2 className="font-black text-[10px] uppercase opacity-40 tracking-widest mb-3">Recently Sung</h2>
            <div className="flex flex-wrap gap-2">
              {sungSongs.slice().reverse().map((s, i) => (
                <div key={i} className="bg-black/5 px-3 py-1 rounded-full text-[10px] font-bold border border-black/5">{s.title}</div>
              ))}
            </div>
          </div>
        )}

        {/* Search & Add */}
        <div className={`rounded-3xl shadow-lg p-6 ${isDark ? 'bg-slate-900' : 'bg-white'}`}>
          <button 
            onClick={() => setShowAddSong(!showAddSong)}
            className="w-full flex justify-between items-center"
          >
            <h2 className="font-black text-lg" style={{ fontFamily: "'Gloria Hallelujah', cursive" }}><i className="ti ti-search" aria-hidden="true"></i> Add a Song</h2>
            <span className="text-xl opacity-50">{showAddSong ? '▼' : '▶'}</span>
          </button>
          {showAddSong && (
            <div className="mt-4">
              <input 
                type="text" placeholder="Search title, lyrics, aliases..." value={searchTerm} onChange={(e) => setSearchTerm(e.target.value)}
                className={`w-full p-4 rounded-2xl mb-4 border outline-none focus:ring-2 focus:ring-[#318160] ${isDark ? 'bg-slate-800 border-[#838C95]/30' : 'bg-slate-50 border-[#838C95]/25'}`}
              />
              <div className="max-h-80 overflow-y-auto space-y-2 mb-6">
                {filteredSongs.map(song => {
                  const pageInfo = getSongPage(song.id);
                  const displayPage = pageInfo.page || 'N/A';
                  const flags = getSongFlags(song.id);
                  const hasLyrics = songHasLyrics(song.id);
                  const isExpanded = expandedLyrics.includes(song.id);
                  const version = getDefaultVersion(song.id);
                  const inQueue = queue.some(s => s.song_title === song.title);
                  const alreadySung = sungSongs.some(s => s.title === song.title);
                  
                  return (
                    <div key={song.id} className={`p-3 rounded-xl border ${inQueue || alreadySung ? 'opacity-50' : ''} ${isDark ? 'border-[#838C95]/30 bg-slate-800/50' : 'border-black/5 bg-black/5'}`}>
                      <div className="flex justify-between items-start">
                        <div className="min-w-0 flex-1">
                          <div className="font-bold text-sm flex items-center gap-1 flex-wrap">
                            {song.title}
                            {hasLyrics && <i className="ti ti-file-text" title="Has lyrics" aria-label="Has lyrics" style={{ fontSize: '0.9em' }}></i>}
                            {inQueue && <span className="text-[10px] bg-[#5371AC]/50 text-white px-1.5 py-0.5 rounded">in queue</span>}
                            {alreadySung && <span className="text-[10px] bg-[#838C95] text-white px-1.5 py-0.5 rounded">sung</span>}
                          </div>
                          <div className="text-[10px] opacity-50 font-black uppercase tracking-tighter">Section {pageInfo.section} • Page {displayPage}</div>
                          {flags.length > 0 && (
                            <div className="flex flex-wrap gap-1 mt-1">
                              {flags.map(flag => {
                                const isExpanded = expandedFlags.includes(flag.id);
                                return (
                                  <button
                                    key={flag.id}
                                    onClick={() => setExpandedFlags(prev => isExpanded ? prev.filter(id => id !== flag.id) : [...prev, flag.id])}
                                    className={`text-[10px] px-2 py-0.5 rounded-full font-bold transition-all ${
                                      isDark ? 'bg-[#C35522]/20 text-[#D45D25] hover:bg-[#C35522]/40' : 'bg-[#C35522]/15 text-[#C35522] hover:bg-[#C35522]/25'
                                    }`}
                                  >
                                    <i className="ti ti-alert-triangle" aria-hidden="true"></i> {flag.flag_type} {isExpanded ? '▲' : '▼'}
                                  </button>
                                );
                              })}
                            </div>
                          )}
                          {flags.filter(f => expandedFlags.includes(f.id)).map(flag => (
                            <div key={`detail-${flag.id}`} className={`text-[10px] mt-1 p-2 rounded ${isDark ? 'bg-[#C35522]/15 text-[#D45D25]' : 'bg-[#C35522]/10 text-[#C35522]'}`}>
                              {flag.explanation || 'No additional details'}
                            </div>
                          ))}
                        </div>
                        <div className="flex items-center gap-2">
                          {hasLyrics && (
                            <button 
                              onClick={() => setExpandedLyrics(prev => isExpanded ? prev.filter(id => id !== song.id) : [...prev, song.id])}
                              className="text-xs opacity-50 hover:opacity-100"
                            >
                              {isExpanded ? '▲' : '▼'}
                            </button>
                          )}
                          <button onClick={() => addToQueue(song)} className="bg-[#318160] text-white w-10 h-10 rounded-full font-bold flex items-center justify-center">＋</button>
                        </div>
                      </div>
                      {isExpanded && version?.lyrics_content && (
                        <div className={`mt-3 p-3 rounded-lg text-xs whitespace-pre-wrap max-h-40 overflow-y-auto ${isDark ? 'bg-slate-900' : 'bg-white'}`}>
                          {version.lyrics_content}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
              <div className="border-t pt-4">
                <p className="text-[10px] font-black uppercase opacity-40 mb-2">Unlisted Song</p>
                <div className="flex gap-2">
                  <input type="text" value={customSongInput} onChange={(e) => setCustomSongInput(e.target.value)} placeholder="Enter song title..." className={`flex-1 p-3 rounded-xl border text-sm ${isDark ? 'bg-slate-800 border-[#838C95]/30' : 'bg-slate-50 border-[#838C95]/25'}`} />
                  <button onClick={addCustomSong} className="bg-[#5371AC] text-white px-5 rounded-xl font-bold text-sm">Add</button>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
      
      {/* Toast Notification */}
      {toast && (
        <div className={`fixed bottom-24 left-1/2 -translate-x-1/2 px-6 py-3 rounded-full shadow-lg font-bold text-sm z-50 animate-in fade-in slide-in-from-bottom-4 duration-300 ${
          toast.type === 'success' ? 'bg-[#318160] text-white' : 'bg-[#C35522] text-white'
        }`}>
          {toast.message}
        </div>
      )}
    </div>
    </>
  );
}