import { useState, useEffect } from 'react';
import Link from 'next/link';
import { fetchMyPermissions, hasPermission } from '../lib/permissions';
import { notifyLegacy } from '../lib/notify';

const SUPABASE_URL = 'https://xjkboyiszwrclireyecd.supabase.co';
const SUPABASE_KEY = 'sb_publishable_E8eTKRrsLnSHEYMD2V2MhQ_S9XUSV5l';

// Topic filter value meaning "items with no topic" (can't clash with a real topic key).
const NO_TOPIC = '__no_topic__';

// Lightweight, dependency-free formatter for idea/feedback descriptions.
// Supports: **bold**, *italic*, # / ## headers, - or * bullet lists, blank-line paragraphs.
// Deliberately does NOT support raw HTML - everything renders as React text nodes, so
// there's no injection risk from user-submitted content.
function renderInline(text, keyPrefix) {
  const parts = text.split(/(\*\*[^*]+\*\*|\*[^*]+\*)/g).filter(p => p !== '');
  return parts.map((part, i) => {
    if (part.startsWith('**') && part.endsWith('**')) {
      return <strong key={`${keyPrefix}-${i}`}>{part.slice(2, -2)}</strong>;
    }
    if (part.startsWith('*') && part.endsWith('*')) {
      return <em key={`${keyPrefix}-${i}`}>{part.slice(1, -1)}</em>;
    }
    return part;
  });
}

function FormattedText({ text }) {
  if (!text) return null;
  const lines = text.split('\n');
  const blocks = [];
  let currentList = null;
  let currentParagraph = [];

  const flushParagraph = (key) => {
    if (currentParagraph.length > 0) {
      blocks.push(
        <p key={`p-${key}`} style={{ margin: '0 0 0.5rem 0' }}>
          {currentParagraph.map((line, i) => (
            <span key={i}>{renderInline(line, `p-${key}-${i}`)}{i < currentParagraph.length - 1 && <br />}</span>
          ))}
        </p>
      );
      currentParagraph = [];
    }
  };
  const flushList = (key) => {
    if (currentList) {
      blocks.push(<ul key={`ul-${key}`} style={{ margin: '0 0 0.5rem 0', paddingLeft: '1.25rem' }}>{currentList}</ul>);
      currentList = null;
    }
  };

  lines.forEach((line, idx) => {
    const trimmed = line.trim();
    if (trimmed === '') {
      flushParagraph(idx);
      flushList(idx);
    } else if (trimmed.startsWith('## ')) {
      flushParagraph(idx);
      flushList(idx);
      blocks.push(<h4 key={`h-${idx}`} style={{ margin: '0.75rem 0 0.25rem 0', fontSize: '1rem', fontWeight: 'bold' }}>{renderInline(trimmed.slice(3), `h-${idx}`)}</h4>);
    } else if (trimmed.startsWith('# ')) {
      flushParagraph(idx);
      flushList(idx);
      blocks.push(<h3 key={`h-${idx}`} style={{ margin: '0.75rem 0 0.25rem 0', fontSize: '1.1rem', fontWeight: 'bold' }}>{renderInline(trimmed.slice(2), `h-${idx}`)}</h3>);
    } else if (trimmed.startsWith('- ') || trimmed.startsWith('* ')) {
      flushParagraph(idx);
      if (!currentList) currentList = [];
      currentList.push(<li key={`li-${idx}`}>{renderInline(trimmed.slice(2), `li-${idx}`)}</li>);
    } else {
      flushList(idx);
      currentParagraph.push(trimmed);
    }
  });
  flushParagraph('end');
  flushList('end');

  return <>{blocks}</>;
}

export default function Ideas() {
  const [user, setUser] = useState(null);
  const [userProfile, setUserProfile] = useState(null);
  const [myPermissions, setMyPermissions] = useState([]);
  const [loading, setLoading] = useState(true);

  
  // Read through the feedback views, which never say who posted: only
  // whether it's mine, and the poster's name when they share it.
  const [requests, setRequests] = useState([]); // live items
  const [trashed, setTrashed] = useState([]); // my own items in the trash (only I can see them)
  const [showTrash, setShowTrash] = useState(false);
  // My own things an admin removed after they were reported (only I see these).
  const [removedMine, setRemovedMine] = useState([]);
  const [showRemoved, setShowRemoved] = useState(false);
  const [comments, setComments] = useState({});

  // Sharing: my current choice for showing my name on feedback
  // ('share' | 'dont_share' | 'ask'), and per-form choices for this post.
  // A form's choice is undefined/null to follow my setting, or true/false.
  const [mySharing, setMySharing] = useState('dont_share');
  const [nameChoices, setNameChoices] = useState({});

  // Editing and deleting my own feedback and comments.
  const [editingId, setEditingId] = useState(null);
  const [editTitle, setEditTitle] = useState('');
  const [editDesc, setEditDesc] = useState('');
  const [confirmTrashId, setConfirmTrashId] = useState(null); // item or comment id waiting for "Yes, delete"
  const [editingCommentId, setEditingCommentId] = useState(null);
  const [editCommentText, setEditCommentText] = useState('');
  const [commentAsAdmin, setCommentAsAdmin] = useState(false);
  const [busy, setBusy] = useState(false);

  // Reporting something as concerning: which thing the form is open for
  // ('feature_requests:<id>', 'feature_comments:<id>' or
  // 'feedback_link_suggestions:<id>'), the reason, and what I've reported
  // while on the page.
  const [reportingFor, setReportingFor] = useState(null);
  const [reportReason, setReportReason] = useState('');
  const [reportedKeys, setReportedKeys] = useState([]);

  const [sortBy, setSortBy] = useState('votes');
  // Status: multi-select now (someone may want "everything not done" =
  // Open + Planned together), defaulting to just Open to match the
  // previous default view. Empty selection means no filter (show all),
  // same convention used elsewhere.
  const [statusFilters, setStatusFilters] = useState(['open']);
  const [filtersExpanded, setFiltersExpanded] = useState(false);
  
  const [showNewForm, setShowNewForm] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newDescription, setNewDescription] = useState('');
  const [newType, setNewType] = useState('feature');
  const [newOptions, setNewOptions] = useState(['', '']);
  const [newTopics, setNewTopics] = useState([]); // value_keys selected for the new submission

  const [typeFilter, setTypeFilter] = useState('all');
  const [topicFilter, setTopicFilter] = useState([]); // multi-select, [] = any topic
  const [topicFilterMode, setTopicFilterMode] = useState('any');
  const [expandedId, setExpandedId] = useState(null);
  const [newComment, setNewComment] = useState('');
  const [message, setMessage] = useState('');
  const [pollOptions, setPollOptions] = useState({});
  const [pollVotes, setPollVotes] = useState({});
  const [myPollVote, setMyPollVote] = useState({});
  const [pollBreakdown, setPollBreakdown] = useState({});
  const [breakdownOpenFor, setBreakdownOpenFor] = useState(null);

  const [topicOptions, setTopicOptions] = useState([]); // option_lists rows, list_key='feedback_topics'
  const [requestTopics, setRequestTopics] = useState({}); // request_id -> [value_key, ...]

  // Related feedback: groups an admin has linked, and links people have suggested.
  const [groups, setGroups] = useState({}); // group id -> feedback_groups row
  const [suggestions, setSuggestions] = useState([]); // feedback_link_suggestions rows, oldest first
  const [linkFormFor, setLinkFormFor] = useState(null); // request id whose link/suggest form is open
  const [linkTargets, setLinkTargets] = useState([]); // other items picked in that form
  const [linkSearch, setLinkSearch] = useState('');
  const [linkNote, setLinkNote] = useState('');
  const [linkName, setLinkName] = useState('');
  const [editingGroupId, setEditingGroupId] = useState(null);
  const [groupNameDraft, setGroupNameDraft] = useState('');
  const [groupDescDraft, setGroupDescDraft] = useState('');
  const [decliningId, setDecliningId] = useState(null); // suggestion id being declined
  const [declineNote, setDeclineNote] = useState('');
  const [linkBusy, setLinkBusy] = useState(false);
  const [suggestionPicks, setSuggestionPicks] = useState({}); // suggestion id -> item ids an admin has ticked to link
  // Tick several items and link (admins) or suggest (everyone else) them all at once.
  const [selectMode, setSelectMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState([]);
  const [bulkName, setBulkName] = useState('');
  const [bulkNote, setBulkNote] = useState('');
  const [submitting, setSubmitting] = useState(false); // stops a quick double click posting twice

  // Filters about the person looking, kept separate from filters about the
  // item itself (Style Guide: personal/relational filters are their own group).
  const [mineFilters, setMineFilters] = useState([]); // 'posted' | 'voted' | 'commented'
  const [mineMode, setMineMode] = useState('any');
  const [relatedFilters, setRelatedFilters] = useState([]); // 'linked' | 'unlinked' | 'suggested'
  const [relatedMode, setRelatedMode] = useState('any');

  const getAuthHeaders = (includeContentType = true) => {
    const token = localStorage.getItem('supabase_access_token') || SUPABASE_KEY;
    const headers = { 'apikey': SUPABASE_KEY, 'Authorization': `Bearer ${token}` };
    if (includeContentType) headers['Content-Type'] = 'application/json';
    return headers;
  };

  useEffect(() => { checkAuth(); }, []);
  useEffect(() => { loadData(); }, []);
  useEffect(() => {
    if (!user) { setMySharing('dont_share'); return; }
    const loadSharing = async () => {
      try {
        const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/my_sharing_choice`, {
          method: 'POST', headers: getAuthHeaders(), body: JSON.stringify({ p_kind: 'feedback_name' })
        });
        if (res.ok) setMySharing((await res.json()) || 'dont_share');
      } catch (error) { console.error('Error loading sharing setting:', error); }
    };
    loadSharing();
  }, [user]);
  useEffect(() => {
    if (!user) { setMyPollVote({}); return; }
    const loadMyVotes = async () => {
      try {
        const res = await fetch(`${SUPABASE_URL}/rest/v1/feature_request_option_votes?select=request_id,option_id&user_id=eq.${user.id}`, { headers: getAuthHeaders(false) });
        const data = await res.json();
        const map = {};
        if (Array.isArray(data)) data.forEach(v => { map[v.request_id] = v.option_id; });
        setMyPollVote(map);
      } catch (error) { console.error('Error loading my poll votes:', error); }
    };
    loadMyVotes();
  }, [user]);

  const checkAuth = async () => {
    try {
      const token = localStorage.getItem('supabase_access_token');
      if (!token) { setLoading(false); return; }
      const res = await fetch(`${SUPABASE_URL}/auth/v1/user`, { headers: getAuthHeaders(false) });
      if (res.ok) {
        const userData = await res.json();
        setUser(userData);
        await loadUserProfile(userData.id);
      }
    } catch (error) { console.log('Auth check failed'); }
    setLoading(false);
  };

  const loadUserProfile = async (userId) => {
    try {
      const headers = getAuthHeaders(false);
      const res = await fetch(`${SUPABASE_URL}/rest/v1/user_profiles?id=eq.${userId}`, { headers });
      const data = await res.json();
      if (Array.isArray(data) && data.length > 0) setUserProfile(data[0]);
      const permissionKeys = await fetchMyPermissions(headers);
      setMyPermissions(permissionKeys);
    } catch (error) { console.error('Error loading profile:', error); }
  };

  // Items, with vote totals and whether I voted (votes themselves are private).
  const loadItems = async () => {
    const reqRes = await fetch(`${SUPABASE_URL}/rest/v1/feedback_items?select=*&order=created_at.desc`, { headers: getAuthHeaders(false), cache: 'no-store' });
    const reqData = await reqRes.json();
    const rows = Array.isArray(reqData) ? reqData : [];
    setRequests(rows.filter(r => !r.deleted_at && !r.removed_at));
    setTrashed(rows.filter(r => r.deleted_at && !r.removed_at));
    setRemovedMine(rows.filter(r => r.removed_at));
  };

  const loadComments = async () => {
    const commentsRes = await fetch(`${SUPABASE_URL}/rest/v1/feedback_comments?select=*&order=created_at.asc`, { headers: getAuthHeaders(false), cache: 'no-store' });
    const commentsData = await commentsRes.json();
    const commentsMap = {};
    if (Array.isArray(commentsData)) {
      commentsData.forEach(c => {
        if (!commentsMap[c.request_id]) commentsMap[c.request_id] = [];
        commentsMap[c.request_id].push(c);
      });
    }
    setComments(commentsMap);
  };

  const loadData = async () => {
    try {
      await loadItems();
      await loadComments();

      const optRes = await fetch(`${SUPABASE_URL}/rest/v1/feature_request_options?select=*&order=display_order.asc`, { headers: getAuthHeaders(false) });
      const optData = await optRes.json();
      const optMap = {};
      if (Array.isArray(optData)) {
        optData.forEach(o => {
          if (!optMap[o.request_id]) optMap[o.request_id] = [];
          optMap[o.request_id].push(o);
        });
      }
      setPollOptions(optMap);

      const pvRes = await fetch(`${SUPABASE_URL}/rest/v1/rpc/get_poll_vote_counts`, {
        method: 'POST',
        headers: getAuthHeaders()
      });
      const pvData = await pvRes.json();
      const countMap = {};
      if (Array.isArray(pvData)) {
        pvData.forEach(row => { countMap[row.option_id] = Number(row.vote_count); });
      }
      setPollVotes(countMap);

      // Load topic option definitions (admin-editable via /option-lists, list_key='feedback_topics')
      const topicOptRes = await fetch(`${SUPABASE_URL}/rest/v1/option_lists?list_key=eq.feedback_topics&select=*&order=display_order.asc`, { headers: getAuthHeaders(false) });
      const topicOptData = await topicOptRes.json();
      setTopicOptions(Array.isArray(topicOptData) ? topicOptData : []);

      // Load topic assignments (join table, many-to-many: a submission can span multiple topics)
      const reqTopicsRes = await fetch(`${SUPABASE_URL}/rest/v1/feature_request_topics?select=request_id,topic_value_key`, { headers: getAuthHeaders(false) });
      const reqTopicsData = await reqTopicsRes.json();
      const reqTopicsMap = {};
      if (Array.isArray(reqTopicsData)) {
        reqTopicsData.forEach(rt => {
          if (!reqTopicsMap[rt.request_id]) reqTopicsMap[rt.request_id] = [];
          reqTopicsMap[rt.request_id].push(rt.topic_value_key);
        });
      }
      setRequestTopics(reqTopicsMap);

      await loadLinks();
    } catch (error) { console.error('Error loading data:', error); }
  };

  // Groups and suggested links. Called on page load, and again after any
  // linking change (with refreshMembership, to pick up which items moved
  // into or out of a group - combining groups can move items the page
  // didn't touch directly).
  const loadLinks = async (refreshMembership = false) => {
    try {
      const headers = getAuthHeaders(false);
      const groupsRes = await fetch(`${SUPABASE_URL}/rest/v1/feedback_groups?select=*`, { headers, cache: 'no-store' });
      const groupsData = await groupsRes.json();
      const groupsMap = {};
      if (Array.isArray(groupsData)) groupsData.forEach(g => { groupsMap[g.id] = g; });
      setGroups(groupsMap);

      const sugRes = await fetch(`${SUPABASE_URL}/rest/v1/feedback_suggestions?select=*&order=created_at.asc`, { headers, cache: 'no-store' });
      const sugData = await sugRes.json();
      setSuggestions(Array.isArray(sugData) ? sugData : []);

      if (refreshMembership) {
        const memRes = await fetch(`${SUPABASE_URL}/rest/v1/feedback_items?select=id,group_id`, { headers, cache: 'no-store' });
        const memData = await memRes.json();
        if (Array.isArray(memData)) {
          const byId = {};
          memData.forEach(m => { byId[m.id] = m.group_id; });
          setRequests(prev => prev.map(r => (r.id in byId ? { ...r, group_id: byId[r.id] } : r)));
        }
      }
    } catch (error) { console.error('Error loading related feedback:', error); }
  };

  // Call one of the database functions that change groups. These check the
  // "Manage feedback" permission themselves; a refusal comes back as an
  // error with the reason, which is shown rather than a false success.
  const callRpc = async (fn, body) => {
    const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/${fn}`, {
      method: 'POST',
      headers: getAuthHeaders(),
      body: JSON.stringify(body)
    });
    if (!res.ok) {
      let detail = `the database returned ${res.status}`;
      try { const err = await res.json(); detail = err.message || detail; } catch (e) { /* not JSON */ }
      throw new Error(detail);
    }
    const text = await res.text();
    return text ? JSON.parse(text) : null;
  };

  // Shared messages, drawn just below the nav bar by _app.js (lib/notify.js).
  const showMessage = (msg) => notifyLegacy(msg);

  const getVoteCount = (requestId) => requests.find(r => r.id === requestId)?.vote_count || 0;
  const hasVoted = (requestId) => !!user && !!requests.find(r => r.id === requestId)?.i_voted;
  // Comments still in the trash show only to their author, in place.
  const getComments = (requestId) => comments[requestId] || [];
  const liveComments = (requestId) => getComments(requestId).filter(c => !c.deleted_at && !c.removed_at);
  // The name on a post, comment or suggestion: shown only when the person shares it.
  const authorLabel = (row) => row?.author_name || 'Anonymous';
  const myName = (userProfile?.display_name || '').trim();
  const daysLeft = (deletedAt) => Math.max(0, 30 - Math.floor((Date.now() - new Date(deletedAt).getTime()) / 86400000));
  const getTopicsForRequest = (requestId) => requestTopics[requestId] || [];
  const getTopicLabel = (valueKey) => topicOptions.find(t => t.value_key === valueKey)?.label || valueKey;
  const isAdmin = hasPermission(myPermissions, 'feedback.manage');

  // --- Related feedback helpers ---
  // A suggestion names two or more items: older ones as a pair, newer ones as a list.
  const getRequest = (requestId) => requests.find(r => r.id === requestId);
  const suggestionItems = (sg) => (Array.isArray(sg.request_ids) && sg.request_ids.length > 0 ? sg.request_ids : [sg.request_a, sg.request_b]).filter(Boolean);
  const pendingForRequest = (requestId) =>
    suggestions.filter(sg => sg.status === 'pending' && !sg.removed_at && suggestionItems(sg).includes(requestId));
  // Declined before: any declined suggestion that put two or more of these items together.
  const declinedAmong = (ids) =>
    suggestions.filter(sg => sg.status === 'declined' && suggestionItems(sg).filter(id => ids.includes(id)).length >= 2);
  const samePendingSet = (ids) =>
    suggestions.find(sg => {
      if (sg.status !== 'pending') return false;
      const items = suggestionItems(sg);
      return items.length === ids.length && items.every(id => ids.includes(id));
    });
  const inSameGroup = (a, b) => {
    const ga = getRequest(a)?.group_id;
    return !!ga && ga === getRequest(b)?.group_id;
  };
  const describeDeclines = (list) =>
    list.map(d => ` on ${new Date(d.decided_at || d.created_at).toLocaleDateString()}${d.admin_notes ? `: "${d.admin_notes}"` : ''}`).join(';');

  const openLinkForm = (requestId) => {
    setLinkFormFor(linkFormFor === requestId ? null : requestId);
    setLinkTargets([]);
    setLinkSearch('');
    setLinkNote('');
    setLinkName('');
  };

  // One path for every way of relating items: admins link them; everyone
  // else signed in sends one suggestion naming all of them.
  const relateItems = async (ids, name, note, nameKey) => {
    const unique = [...new Set(ids)];
    if (unique.length < 2) throw new Error('Pick at least two items.');
    if (isAdmin) {
      await callRpc('link_feedback', {
        p_request_ids: unique,
        p_name: (name || '').trim() || null,
        p_description: (note || '').trim() || null
      });
      // Waiting suggestions whose items are all among these are now settled by the link.
      const settled = suggestions.filter(sg =>
        sg.status === 'pending' && suggestionItems(sg).every(id => unique.includes(id)));
      for (const sg of settled) {
        await callRpc('decide_feedback_suggestion', { p_suggestion_id: sg.id, p_accept: true, p_note: null });
      }
      return `✅ Linked ${unique.length} items as related feedback`;
    }
    const res = await fetch(`${SUPABASE_URL}/rest/v1/feedback_link_suggestions`, {
      method: 'POST',
      headers: { ...getAuthHeaders(), 'Prefer': 'return=minimal' },
      body: JSON.stringify({ request_ids: unique, note: (note || '').trim() || null, created_by: user.id, show_name: nameToSave(nameKey) })
    });
    if (!res.ok) {
      let detail = `the database returned ${res.status}`;
      try { const err = await res.json(); detail = err.message || detail; } catch (e) { /* not JSON */ }
      throw new Error(detail);
    }
    return '✅ Suggestion sent - an admin will take a look';
  };

  const submitLink = async (requestId) => {
    if (!user || linkTargets.length === 0 || linkBusy) return;
    setLinkBusy(true);
    try {
      const msg = await relateItems([requestId, ...linkTargets], linkName, linkNote, 'link');
      setLinkFormFor(null);
      clearNameChoice('link');
      await loadLinks(true);
      showMessage(msg);
    } catch (error) {
      console.error('Error linking feedback:', error);
      showMessage(`❌ Couldn't save that: ${error.message}`);
    }
    setLinkBusy(false);
  };

  // Accepting may link only the ticked items (at least two); declining keeps
  // the suggestion on record so it shows as "declined before".
  const decideSuggestion = async (sg, accept, note) => {
    if (linkBusy) return;
    const items = suggestionItems(sg);
    const picked = suggestionPicks[sg.id] || items;
    if (accept && picked.length < 2) { showMessage('❌ Tick at least two items to link'); return; }
    setLinkBusy(true);
    try {
      await callRpc('decide_feedback_suggestion', {
        p_suggestion_id: sg.id,
        p_accept: accept,
        p_note: (note || '').trim() || null,
        p_request_ids: accept && picked.length < items.length ? picked : null
      });
      setDecliningId(null);
      setDeclineNote('');
      await loadLinks(true);
      showMessage(accept ? '✅ Linked as related feedback' : '✅ Suggestion declined');
    } catch (error) {
      console.error('Error deciding suggestion:', error);
      showMessage(`❌ Couldn't save that: ${error.message}`);
    }
    setLinkBusy(false);
  };

  const unlinkRequest = async (requestId) => {
    if (linkBusy) return;
    setLinkBusy(true);
    try {
      await callRpc('unlink_feedback', { p_request_id: requestId });
      await loadLinks(true);
      showMessage('✅ Removed from the group');
    } catch (error) {
      console.error('Error unlinking feedback:', error);
      showMessage(`❌ Couldn't save that: ${error.message}`);
    }
    setLinkBusy(false);
  };

  const toggleSelected = (requestId) =>
    setSelectedIds(prev => (prev.includes(requestId) ? prev.filter(id => id !== requestId) : [...prev, requestId]));

  const stopSelecting = () => {
    setSelectMode(false);
    setSelectedIds([]);
    setBulkName('');
    setBulkNote('');
  };

  const linkSelected = async () => {
    if (selectedIds.length < 2 || linkBusy) return;
    setLinkBusy(true);
    try {
      const msg = await relateItems(selectedIds, bulkName, bulkNote, 'bulk');
      stopSelecting();
      clearNameChoice('bulk');
      await loadLinks(true);
      showMessage(msg);
    } catch (error) {
      console.error('Error linking selected feedback:', error);
      showMessage(`❌ Couldn't save that: ${error.message}`);
    }
    setLinkBusy(false);
  };

  const startEditGroup = (group) => {
    setEditingGroupId(group.id);
    setGroupNameDraft(group.name || '');
    setGroupDescDraft(group.description || '');
  };

  const saveGroup = async (groupId) => {
    if (linkBusy) return;
    setLinkBusy(true);
    try {
      await callRpc('update_feedback_group', { p_group_id: groupId, p_name: groupNameDraft, p_description: groupDescDraft });
      setEditingGroupId(null);
      await loadLinks();
      showMessage('✅ Group saved');
    } catch (error) {
      console.error('Error saving group:', error);
      showMessage(`❌ Couldn't save that: ${error.message}`);
    }
    setLinkBusy(false);
  };

  const toggleVote = async (requestId) => {
    if (!user) return;
    const alreadyVoted = hasVoted(requestId);
    // Votes are private: only the total, and whether I voted, are shown.
    // One vote each (the database allows only one per person per item).
    try {
      const r = alreadyVoted
        ? await fetch(`${SUPABASE_URL}/rest/v1/feature_votes?request_id=eq.${requestId}&user_id=eq.${user.id}`, {
            method: 'DELETE',
            headers: getAuthHeaders()
          })
        : await fetch(`${SUPABASE_URL}/rest/v1/feature_votes`, {
            method: 'POST',
            headers: { ...getAuthHeaders(), 'Prefer': 'return=minimal' },
            body: JSON.stringify({ request_id: requestId, user_id: user.id })
          });
      if (!r.ok) {
        // Most likely the page was out of date (say, voted in another tab): catch up.
        await loadItems();
        throw new Error(`the database returned ${r.status}`);
      }
      setRequests(prev => prev.map(x => (x.id === requestId
        ? { ...x, i_voted: !alreadyVoted, vote_count: Math.max(0, (x.vote_count || 0) + (alreadyVoted ? -1 : 1)) }
        : x)));
    } catch (error) {
      console.error('Error toggling vote:', error);
      showMessage('❌ Error voting');
    }
  };

  const toggleBreakdown = async (requestId) => {
    if (breakdownOpenFor === requestId) { setBreakdownOpenFor(null); return; }
    setBreakdownOpenFor(requestId);
    if (pollBreakdown[requestId]) return;
    try {
      const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/get_poll_vote_breakdown_by_role`, {
        method: 'POST',
        headers: getAuthHeaders(),
        body: JSON.stringify({ p_request_id: requestId })
      });
      const data = await res.json();
      const byOption = {};
      if (Array.isArray(data)) {
        data.forEach(row => {
          if (!byOption[row.option_id]) byOption[row.option_id] = {};
          byOption[row.option_id][row.role] = Number(row.vote_count);
        });
      }
      setPollBreakdown(prev => ({ ...prev, [requestId]: byOption }));
    } catch (error) {
      console.error('Error loading vote breakdown:', error);
      showMessage('❌ Could not load breakdown');
    }
  };

  const castPollVote = async (requestId, optionId) => {
    if (!user) return;
    const previousOptionId = myPollVote[requestId];
    try {
      if (previousOptionId === optionId) return;
      if (previousOptionId) {
        await fetch(`${SUPABASE_URL}/rest/v1/feature_request_option_votes?request_id=eq.${requestId}&user_id=eq.${user.id}`, {
          method: 'PATCH',
          headers: { ...getAuthHeaders(), 'Prefer': 'return=minimal' },
          body: JSON.stringify({ option_id: optionId })
        });
        setPollVotes(prev => ({
          ...prev,
          [previousOptionId]: Math.max(0, (prev[previousOptionId] || 1) - 1),
          [optionId]: (prev[optionId] || 0) + 1
        }));
      } else {
        await fetch(`${SUPABASE_URL}/rest/v1/feature_request_option_votes`, {
          method: 'POST',
          headers: { ...getAuthHeaders(), 'Prefer': 'return=minimal' },
          body: JSON.stringify({ request_id: requestId, option_id: optionId, user_id: user.id })
        });
        setPollVotes(prev => ({ ...prev, [optionId]: (prev[optionId] || 0) + 1 }));
      }
      setMyPollVote(prev => ({ ...prev, [requestId]: optionId }));
    } catch (error) {
      console.error('Error voting on option:', error);
      showMessage('❌ Error voting');
    }
  };

  // --- Showing my name ---
  // A form's choice: undefined/null follows my sharing setting (and keeps
  // following it if I change the setting later); true/false is fixed for
  // that post. With "Always ask me", every post needs a choice.
  const nameChoiceFor = (key) => (nameChoices[key] === undefined ? null : nameChoices[key]);
  const setNameChoice = (key, value) => setNameChoices(prev => ({ ...prev, [key]: value }));
  const clearNameChoice = (key) => setNameChoices(prev => { const next = { ...prev }; delete next[key]; return next; });
  const nameToSave = (key) => nameChoiceFor(key);
  const nameReady = (key) => mySharing !== 'ask' || nameChoiceFor(key) !== null;
  const showsName = (key) => {
    const v = nameChoiceFor(key);
    return v === null ? mySharing === 'share' : v;
  };

  const submitIdea = async () => {
    if (!user || !newTitle.trim() || submitting || !nameReady('new')) return;
    setSubmitting(true);
    try { await submitIdeaNow(); } finally { setSubmitting(false); }
  };

  const submitIdeaNow = async () => {
    if (ADMIN_ONLY_TYPES.includes(newType) && !isAdmin) {
      showMessage('❌ Only admins can post this type');
      return;
    }
    try {
      // Only the new id comes back; the item itself is read through the view.
      const res = await fetch(`${SUPABASE_URL}/rest/v1/feature_requests?select=id`, {
        method: 'POST',
        headers: { ...getAuthHeaders(), 'Prefer': 'return=representation' },
        body: JSON.stringify({
          title: newTitle.trim(),
          description: newDescription.trim() || null,
          request_type: newType,
          created_by: user.id,
          show_name: nameToSave('new')
        })
      });
      if (!res.ok) {
        const errorText = await res.text();
        console.error('Idea submit failed:', res.status, errorText);
        showMessage(`❌ Error submitting: ${errorText.substring(0, 200)}`);
        return;
      }
      const data = await res.json();
      if (data[0]) {
        const newRequestId = data[0].id;
        const itemRes = await fetch(`${SUPABASE_URL}/rest/v1/feedback_items?id=eq.${newRequestId}&select=*`, { headers: getAuthHeaders(false), cache: 'no-store' });
        const itemData = await itemRes.json();
        if (Array.isArray(itemData) && itemData[0]) setRequests(prev => [itemData[0], ...prev]);
        else await loadItems();

        const filledOptions = newOptions.map(o => o.trim()).filter(Boolean);
        if (newType === 'needs_input' && filledOptions.length > 0) {
          const optRes = await fetch(`${SUPABASE_URL}/rest/v1/feature_request_options`, {
            method: 'POST',
            headers: { ...getAuthHeaders(), 'Prefer': 'return=representation' },
            body: JSON.stringify(filledOptions.map((text, i) => ({
              request_id: newRequestId,
              option_text: text,
              display_order: i
            })))
          });
          const optData = await optRes.json();
          if (Array.isArray(optData)) {
            setPollOptions(prev => ({ ...prev, [newRequestId]: optData }));
          }
        }

        // Save topic assignments, if any were selected - topics are optional.
        // If this write fails, the idea itself was still created successfully,
        // so we don't roll anything back - just tell the person the topics
        // specifically didn't save.
        let topicsSavedOk = true;
        if (newTopics.length > 0) {
          const topicRes = await fetch(`${SUPABASE_URL}/rest/v1/feature_request_topics`, {
            method: 'POST',
            headers: { ...getAuthHeaders(), 'Prefer': 'return=minimal' },
            body: JSON.stringify(newTopics.map(topicValueKey => ({
              request_id: newRequestId,
              topic_value_key: topicValueKey
            })))
          });
          if (topicRes.ok) {
            setRequestTopics(prev => ({ ...prev, [newRequestId]: newTopics }));
          } else {
            const errorText = await topicRes.text();
            console.error('Topic assignment failed:', topicRes.status, errorText);
            topicsSavedOk = false;
          }
        }

        setNewTitle('');
        setNewDescription('');
        setNewType('feature');
        setNewOptions(['', '']);
        setNewTopics([]);
        clearNameChoice('new');
        setShowNewForm(false);
        showMessage(topicsSavedOk ? '✅ Idea submitted!' : '✅ Idea submitted, but topics could not be saved');
      }
    } catch (error) {
      console.error('Error submitting idea:', error);
      showMessage('❌ Error submitting');
    }
  };

  // Admins can comment as "Admin" (no name shown either way) or as themselves.
  const addComment = async (requestId) => {
    const asAdmin = isAdmin && commentAsAdmin;
    if (!user || !newComment.trim() || busy || (!asAdmin && !nameReady('comment'))) return;
    setBusy(true);
    try {
      const res = await fetch(`${SUPABASE_URL}/rest/v1/feature_comments`, {
        method: 'POST',
        headers: { ...getAuthHeaders(), 'Prefer': 'return=minimal' },
        body: JSON.stringify({
          request_id: requestId,
          user_id: user.id,
          comment: newComment.trim(),
          as_admin: asAdmin,
          show_name: asAdmin ? null : nameToSave('comment')
        })
      });
      if (!res.ok) {
        let detail = `the database returned ${res.status}`;
        try { const err = await res.json(); detail = err.message || detail; } catch (e) { /* not JSON */ }
        throw new Error(detail);
      }
      await loadComments();
      setNewComment('');
      setCommentAsAdmin(false);
      clearNameChoice('comment');
    } catch (error) {
      console.error('Error adding comment:', error);
      showMessage(`❌ Couldn't post that comment: ${error.message}`);
    }
    setBusy(false);
  };

  // --- My own feedback and comments: edit, delete (to the trash), restore ---
  const runMine = async (fn, body, successText, after) => {
    if (busy) return false;
    setBusy(true);
    try {
      await callRpc(fn, body);
      if (after) after();
      await loadItems();
      await loadComments();
      showMessage(successText);
      setBusy(false);
      return true;
    } catch (error) {
      console.error(`Error (${fn}):`, error);
      showMessage(`❌ Couldn't save that: ${error.message}`);
      setBusy(false);
      return false;
    }
  };

  const startEdit = (req) => {
    setEditingId(req.id);
    setEditTitle(req.title || '');
    setEditDesc(req.description || '');
    setNameChoice('edit', req.my_show_name === undefined ? null : req.my_show_name);
    setConfirmTrashId(null);
  };

  const saveEdit = (req) => {
    if (!editTitle.trim() || !nameReady('edit')) return;
    runMine('edit_my_feedback', {
      p_request_id: req.id, p_title: editTitle, p_description: editDesc, p_show_name: nameToSave('edit')
    }, '✅ Saved', () => { setEditingId(null); clearNameChoice('edit'); });
  };

  const trashItem = (req) => runMine('trash_my_feedback', { p_request_id: req.id },
    '🗑️ Moved to the trash. You can restore it for 30 days.', () => setConfirmTrashId(null));

  const restoreItem = (req) => runMine('restore_feedback', { p_request_id: req.id }, '✅ Restored');

  // A copy is saved when it's reported, so it can still be reviewed if it's
  // later edited or deleted. Who reported and who posted stay private.
  const submitReport = async (table, id) => {
    const key = `${table}:${id}`;
    if (busy || !reportReason.trim()) return;
    setBusy(true);
    try {
      await callRpc('report_concern', { p_target_table: table, p_target_id: id, p_reason: reportReason });
      setReportedKeys(prev => [...prev, key]);
      setReportingFor(null);
      setReportReason('');
      showMessage('✅ Thanks for letting us know. A platform health admin will take a look, and your report is private.');
    } catch (error) {
      console.error('Error reporting:', error);
      showMessage(`❌ Couldn't send that report: ${error.message}`);
    }
    setBusy(false);
  };

  const startEditComment = (c) => {
    setEditingCommentId(c.id);
    setEditCommentText(c.comment || '');
    setNameChoice('editComment', c.my_show_name === undefined ? null : c.my_show_name);
    setConfirmTrashId(null);
  };

  const saveEditComment = (c) => {
    if (!editCommentText.trim() || (!c.as_admin && !nameReady('editComment'))) return;
    runMine('edit_my_comment', {
      p_comment_id: c.id, p_comment: editCommentText, p_show_name: c.as_admin ? null : nameToSave('editComment')
    }, '✅ Saved', () => { setEditingCommentId(null); clearNameChoice('editComment'); });
  };

  const trashComment = (c) => runMine('trash_my_comment', { p_comment_id: c.id },
    '🗑️ Comment deleted. You can restore it for 30 days.', () => setConfirmTrashId(null));

  const restoreComment = (c) => runMine('restore_comment', { p_comment_id: c.id }, '✅ Comment restored');

  const updateStatus = async (requestId, newStatus) => {
    try {
      const res = await fetch(`${SUPABASE_URL}/rest/v1/feature_requests?id=eq.${requestId}`, {
        method: 'PATCH',
        headers: getAuthHeaders(),
        body: JSON.stringify({ status: newStatus, updated_at: new Date().toISOString() })
      });
      if (!res.ok) {
        const errorText = await res.text();
        console.error('Status update failed:', res.status, errorText);
        showMessage(`❌ Could not update status: ${errorText.substring(0, 200)}`);
        return;
      }
      setRequests(prev => prev.map(r => r.id === requestId ? { ...r, status: newStatus } : r));
      showMessage('✅ Status updated');
    } catch (error) {
      console.error('Error updating status:', error);
      showMessage('❌ Error updating');
    }
  };

  // Toggle a topic on an existing request (admin-only from the list view - the
  // submitter picks topics at creation time via newTopics, but admins can
  // recategorize afterward since they're the ones who'll rely on filtering by it).
  const toggleRequestTopic = async (requestId, topicValueKey) => {
    const current = getTopicsForRequest(requestId);
    const isSet = current.includes(topicValueKey);
    try {
      if (isSet) {
        const res = await fetch(`${SUPABASE_URL}/rest/v1/feature_request_topics?request_id=eq.${requestId}&topic_value_key=eq.${topicValueKey}`, {
          method: 'DELETE', headers: getAuthHeaders(false)
        });
        if (!res.ok) { showMessage('❌ Could not remove topic'); return; }
        setRequestTopics(prev => ({ ...prev, [requestId]: current.filter(t => t !== topicValueKey) }));
      } else {
        const res = await fetch(`${SUPABASE_URL}/rest/v1/feature_request_topics`, {
          method: 'POST',
          headers: { ...getAuthHeaders(), 'Prefer': 'return=minimal' },
          body: JSON.stringify({ request_id: requestId, topic_value_key: topicValueKey })
        });
        if (!res.ok) { showMessage('❌ Could not add topic'); return; }
        setRequestTopics(prev => ({ ...prev, [requestId]: [...current, topicValueKey] }));
      }
    } catch (error) {
      console.error('Error toggling topic:', error);
      showMessage('❌ Error updating topic');
    }
  };

  // Base filter (everything except type) - used both for the main list and
  // for computing per-type counts, so the counts reflect status/topic filters
  // currently active without also collapsing to the selected type itself.
  const matchesNonTypeFilters = (r) => {
    if (statusFilters.length > 0 && !statusFilters.includes(r.status)) return false;
    if (topicFilter.length > 0) {
      const reqTopics = getTopicsForRequest(r.id);
      // NO_TOPIC matches items that have no topic at all.
      const hasTopic = (t) => (t === NO_TOPIC ? reqTopics.length === 0 : reqTopics.includes(t));
      const matches = topicFilterMode === 'all' ? topicFilter.every(hasTopic) : topicFilter.some(hasTopic);
      if (!matches) return false;
    }
    if (mineFilters.length > 0 && user) {
      const isMine = (m) => {
        if (m === 'posted') return !!r.is_mine;
        if (m === 'voted') return !!r.i_voted;
        if (m === 'commented') return liveComments(r.id).some(c => c.is_mine);
        return false;
      };
      const matches = mineMode === 'all' ? mineFilters.every(isMine) : mineFilters.some(isMine);
      if (!matches) return false;
    }
    if (relatedFilters.length > 0) {
      const isRelated = (k) => {
        if (k === 'linked') return !!(r.group_id && groups[r.group_id]);
        if (k === 'unlinked') return !(r.group_id && groups[r.group_id]);
        if (k === 'suggested') return pendingForRequest(r.id).length > 0;
        return false;
      };
      const matches = relatedMode === 'all' ? relatedFilters.every(isRelated) : relatedFilters.some(isRelated);
      if (!matches) return false;
    }
    return true;
  };

  const filteredRequests = requests
    .filter(matchesNonTypeFilters)
    .filter(r => typeFilter === 'all' || (r.request_type || 'feature') === typeFilter)
    .sort((a, b) => {
      if (sortBy === 'votes') return getVoteCount(b.id) - getVoteCount(a.id);
      return new Date(b.created_at) - new Date(a.created_at);
    });

  // Linked feedback is shown together, as one block. A group takes its place
  // in the list from its strongest item: the one with the most votes (or,
  // sorting by recent, the newest), since that's the item decisions go by.
  const compareRequests = (a, b) => {
    if (sortBy === 'votes') {
      const diff = getVoteCount(b.id) - getVoteCount(a.id);
      if (diff !== 0) return diff;
    }
    return new Date(b.created_at) - new Date(a.created_at);
  };
  const blocks = (() => {
    const byKey = new Map();
    filteredRequests.forEach(r => {
      const groupId = r.group_id && groups[r.group_id] ? r.group_id : null;
      const key = groupId ? `g:${groupId}` : `r:${r.id}`;
      if (!byKey.has(key)) byKey.set(key, { key, groupId, members: [] });
      byKey.get(key).members.push(r);
    });
    const list = [...byKey.values()];
    list.forEach(b => b.members.sort(compareRequests));
    list.sort((x, y) => compareRequests(x.members[0], y.members[0]));
    return list;
  })();
  const groupSize = (groupId) => requests.filter(r => r.group_id === groupId).length;

  // Count of items matching a given type AND all currently-active non-type
  // filters (status, topic) - this is what makes the tab badges reflect the
  // active filter instead of always showing the all-time total for that type.
  const countForType = (t) => requests.filter(r => matchesNonTypeFilters(r) && (r.request_type || 'feature') === t).length;

  const typeLabels = {
    feature: { icon: 'star', label: 'Feature Request', color: '#3B9B73' },
    bug: { icon: 'bug', label: 'Bug Report', color: '#D45D25' },
    improvement: { icon: 'bulb', label: 'Improvement', color: '#6882B6' },
    needs_input: { icon: 'message-question', label: 'Needs Input', color: '#8F74B4' }
  };
  // Separate fill-specific shades for the one spot (active type tab) that
  // uses these as a solid background with white text - the accent shades
  // above are calibrated for text-on-dark-background contrast, not
  // necessarily deep enough for white text on top of them as a fill.
  const typeFillColors = {
    feature: '#256B45',
    bug: '#C35522',
    improvement: '#5371AC',
    needs_input: '#7959A6'
  };

  const POSTABLE_TYPES = ['feature', 'bug', 'improvement'];
  const ADMIN_ONLY_TYPES = ['needs_input'];

  const statusColors = {
    open: { bg: '#334155', text: '#838C95' },
    planned: { bg: '#6882B620', text: '#6882B6' },
    done: { bg: '#3B9B7320', text: '#3B9B73' },
    declined: { bg: '#D45D2520', text: '#D45D25' }
  };

  const s = {
    container: { minHeight: '100vh', background: '#0f172a', color: '#fff', paddingTop: '4rem' },
    wrapper: { maxWidth: '800px', margin: '0 auto', padding: '1.5rem' },
    header: { marginBottom: '1.5rem' },
    title: { fontSize: '2rem', fontWeight: 'bold', marginBottom: '0.5rem' },
    subtitle: { color: '#838C95', fontSize: '0.875rem' },
    btn: { background: '#256B45', color: '#fff', border: 'none', padding: '0.5rem 1rem', borderRadius: '0.375rem', cursor: 'pointer', fontSize: '0.875rem', fontWeight: '500' },
    btnSec: { background: '#334155', color: '#fff', border: 'none', padding: '0.5rem 1rem', borderRadius: '0.375rem', cursor: 'pointer', fontSize: '0.875rem' },
    input: { width: '100%', padding: '0.75rem', background: '#1e293b', border: '1px solid #334155', borderRadius: '0.5rem', color: '#fff', outline: 'none', fontSize: '0.875rem', marginBottom: '0.75rem' },
    textarea: { width: '100%', padding: '0.75rem', background: '#1e293b', border: '1px solid #334155', borderRadius: '0.5rem', color: '#fff', outline: 'none', fontSize: '0.875rem', marginBottom: '0.75rem', minHeight: '100px', resize: 'vertical' },
    select: { padding: '0.5rem', background: '#1e293b', border: '1px solid #334155', borderRadius: '0.375rem', color: '#fff', fontSize: '0.875rem' },
    card: { background: '#1e293b', borderRadius: '0.75rem', border: '1px solid #334155', marginBottom: '1rem', overflow: 'hidden' },
    filters: { display: 'flex', gap: '0.75rem', marginBottom: '1rem', flexWrap: 'wrap', alignItems: 'center' },
    message: { position: 'fixed', bottom: '2rem', left: '50%', transform: 'translateX(-50%)', background: '#1e293b', border: '1px solid #334155', padding: '0.75rem 1.5rem', borderRadius: '0.5rem', zIndex: 100 },
    topicChip: (selected) => ({
      padding: '0.3rem 0.6rem', borderRadius: '1rem', fontSize: '0.75rem', cursor: 'pointer',
      border: selected ? '2px solid #3B9B73' : '1px solid #334155',
      background: selected ? '#3B9B7320' : '#1e293b',
      color: selected ? '#3B9B73' : '#838C95'
    }),
    topicBadge: { display: 'inline-block', background: '#334155', color: '#838C95', padding: '0.15rem 0.5rem', borderRadius: '1rem', fontSize: '0.7rem', marginRight: '0.375rem', marginBottom: '0.25rem' }
  };

  const filtersChanged = statusFilters.length !== 1 || statusFilters[0] !== 'open'
    || topicFilter.length > 0 || mineFilters.length > 0 || relatedFilters.length > 0;

  // A small multi-select filter group: checkboxes, with its own any/all
  // choice (Style Guide: explicit any/all on every multi-select group).
  const renderCheckGroup = (title, radioName, options, selected, setSelected, mode, setMode) => (
    <div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.375rem' }}>
        <div style={{ fontSize: '0.7rem', color: '#838C95', textTransform: 'uppercase' }}>{title}</div>
        <div style={{ display: 'flex', gap: '0.5rem', fontSize: '0.75rem' }}>
          <label style={{ display: 'flex', alignItems: 'center', gap: '0.25rem', cursor: 'pointer' }}>
            <input type="radio" name={radioName} checked={mode === 'any'} onChange={() => setMode('any')} /> any
          </label>
          <label style={{ display: 'flex', alignItems: 'center', gap: '0.25rem', cursor: 'pointer' }}>
            <input type="radio" name={radioName} checked={mode === 'all'} onChange={() => setMode('all')} /> all
          </label>
        </div>
      </div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem' }}>
        {options.map(o => (
          <label key={o.value} style={{ display: 'flex', alignItems: 'center', gap: '0.3rem', fontSize: '0.8rem', cursor: 'pointer' }}>
            <input
              type="checkbox"
              checked={selected.includes(o.value)}
              onChange={() => setSelected(prev => prev.includes(o.value) ? prev.filter(v => v !== o.value) : [...prev, o.value])}
            />
            {o.label}
          </label>
        ))}
      </div>
    </div>
  );

  // Whether my name shows on this post. Follows my sharing setting unless I
  // pick differently here; with "Always ask me" there's a choice every time.
  const renderNameChoice = (key) => {
    const choice = nameChoiceFor(key);
    const shown = showsName(key);
    const linkBtn = { background: 'none', border: 'none', color: '#6882B6', cursor: 'pointer', fontSize: '0.75rem', padding: 0, textDecoration: 'underline' };
    const noName = shown && !myName && (
      <span style={{ display: 'block', marginTop: '0.2rem' }}>
        You don't have a display name yet, so this will still show as Anonymous. <Link href="/profile" style={{ color: '#6882B6' }}>Add one on your profile</Link>.
      </span>
    );
    if (mySharing === 'ask') {
      const opt = (value, label) => (
        <label style={{ display: 'flex', alignItems: 'center', gap: '0.3rem', cursor: 'pointer', color: '#e2e8f0' }}>
          <input type="radio" name={`name-${key}`} checked={choice === value} onChange={() => setNameChoice(key, value)} style={{ accentColor: '#5371AC' }} />
          {label}
        </label>
      );
      return (
        <div style={{ fontSize: '0.75rem', color: '#838C95', margin: '0 0 0.6rem' }}>
          <div style={{ marginBottom: '0.25rem' }}>
            Show your name on this? <span style={{ color: '#D45D25' }}>*</span>
            {' '}<Link href="/profile" style={{ color: '#6882B6' }}>Sharing settings</Link>
          </div>
          <div style={{ display: 'flex', gap: '1rem', flexWrap: 'wrap' }}>
            {opt(true, myName ? `Show my name (${myName})` : 'Show my name')}
            {opt(false, 'Post anonymously')}
          </div>
          {noName}
        </div>
      );
    }
    const settingShows = mySharing === 'share';
    return (
      <div style={{ fontSize: '0.75rem', color: '#838C95', margin: '0 0 0.6rem' }}>
        <i className={`ti ti-${shown ? 'user' : 'user-question'}`} aria-hidden="true"></i>{' '}
        {shown ? <>Posting as <strong style={{ color: '#e2e8f0' }}>{myName || 'Anonymous'}</strong></> : <>Posting <strong style={{ color: '#e2e8f0' }}>anonymously</strong></>}
        {choice !== null && <span> (just this one)</span>}
        {' · '}
        <button type="button" onClick={() => setNameChoice(key, !shown === settingShows ? null : !shown)} style={linkBtn}>
          {shown ? 'Post anonymously instead' : 'Show my name instead'}
        </button>
        {' · '}
        <Link href="/profile" style={{ color: '#6882B6' }}>Sharing settings</Link>
        {noName}
      </div>
    );
  };

  const smallLinkBtn = { background: 'none', border: 'none', color: '#838C95', cursor: 'pointer', fontSize: '0.75rem', padding: 0 };

  // "Report" on someone else's feedback, comment or suggestion.
  const renderReportLink = (table, id, what) => {
    if (!user) return null;
    const key = `${table}:${id}`;
    if (reportedKeys.includes(key)) {
      return <span style={{ fontSize: '0.75rem', color: '#838C95' }}><i className="ti ti-flag" aria-hidden="true"></i> Reported</span>;
    }
    return (
      <button
        onClick={() => { setReportingFor(reportingFor === key ? null : key); setReportReason(''); }}
        style={smallLinkBtn}
        title={`Report this ${what} as concerning`}
      >
        <i className="ti ti-flag" aria-hidden="true"></i> Report
      </button>
    );
  };

  const renderReportForm = (table, id, what) => {
    if (reportingFor !== `${table}:${id}`) return null;
    return (
      <div style={{ marginTop: '0.5rem', padding: '0.6rem 0.75rem', background: '#0f172a', border: '1px solid #C35522', borderRadius: '0.5rem' }}>
        <div style={{ fontSize: '0.8rem', color: '#e2e8f0', marginBottom: '0.4rem' }}>
          What's concerning about this {what}? <span style={{ color: '#D45D25' }}>*</span>
        </div>
        <textarea
          value={reportReason}
          onChange={(e) => setReportReason(e.target.value)}
          placeholder="A few words is fine"
          style={{ ...s.textarea, minHeight: '60px', marginBottom: '0.4rem', boxSizing: 'border-box' }}
        />
        <div style={{ fontSize: '0.75rem', color: '#838C95', marginBottom: '0.5rem' }}>
          Platform health admins will see it as it is right now, even if it's changed or deleted later. Your report is private: nobody is told who sent it.
        </div>
        <div style={{ display: 'flex', gap: '0.5rem' }}>
          <button onClick={() => submitReport(table, id)} disabled={busy || !reportReason.trim()}
            style={{ ...s.btn, background: '#C35522', opacity: (busy || !reportReason.trim()) ? 0.5 : 1, fontSize: '0.8rem', padding: '0.35rem 0.75rem' }}>Send report</button>
          <button onClick={() => setReportingFor(null)} style={{ ...s.btnSec, fontSize: '0.8rem', padding: '0.35rem 0.75rem' }}>Cancel</button>
        </div>
      </div>
    );
  };

  const renderCard = (req) => {
    const voteCount = getVoteCount(req.id);
    const voted = hasVoted(req.id);
    const reqComments = getComments(req.id);
    const commentCount = liveComments(req.id).length;
    const isExpanded = expandedId === req.id;
    const isEditing = editingId === req.id;
    const statusColor = statusColors[req.status] || statusColors.open;
    const reqType = typeLabels[req.request_type] || typeLabels.feature;
    const reqTopics = getTopicsForRequest(req.id);

    return (
      <div key={req.id} style={s.card}>
        <div style={{ display: 'flex' }}>
          <div style={{ 
            padding: '1rem', 
            display: 'flex', 
            flexDirection: 'column', 
            alignItems: 'center', 
            borderRight: '1px solid #334155',
            minWidth: '60px'
          }}>
            <button
              onClick={() => user && toggleVote(req.id)}
              disabled={!user}
              style={{
                background: voted ? '#256B45' : '#334155',
                border: 'none',
                borderRadius: '0.375rem',
                padding: '0.5rem',
                cursor: user ? 'pointer' : 'default',
                opacity: user ? 1 : 0.5,
                transition: 'background 0.2s'
              }}
            >
              <span style={{ fontSize: '1.25rem' }}>▲</span>
            </button>
            <span style={{ fontWeight: 'bold', fontSize: '1.25rem', marginTop: '0.25rem' }}>{voteCount}</span>
          </div>

          <div style={{ flex: 1, padding: '1rem' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '0.5rem', marginBottom: '0.5rem' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                <span style={{ 
                  fontSize: '0.7rem', 
                  padding: '0.2rem 0.5rem', 
                  borderRadius: '0.25rem',
                  background: `${reqType.color}20`,
                  color: reqType.color
                }}>
                  <i className={`ti ti-${reqType.icon}`} style={{ fontSize: '0.9em' }} aria-hidden="true"></i> {reqType.label}
                </span>
                {selectMode && (
                  <input
                    type="checkbox"
                    checked={selectedIds.includes(req.id)}
                    onChange={() => toggleSelected(req.id)}
                    aria-label={`Select "${req.title}" to link`}
                    style={{ width: '1.1rem', height: '1.1rem', cursor: 'pointer' }}
                  />
                )}
                <h3 style={{ fontWeight: 'bold', fontSize: '1.1rem' }}>{req.title}</h3>
              </div>
              <span style={{ 
                fontSize: '0.7rem', 
                padding: '0.25rem 0.5rem', 
                borderRadius: '0.25rem',
                background: statusColor.bg,
                color: statusColor.text,
                textTransform: 'uppercase',
                fontWeight: 'bold',
                whiteSpace: 'nowrap'
              }}>
                {req.status}
              </span>
            </div>

            {/* Topic badges */}
            {reqTopics.length > 0 && (
              <div style={{ marginBottom: '0.5rem' }}>
                {reqTopics.map(tk => <span key={tk} style={s.topicBadge}>{getTopicLabel(tk)}</span>)}
              </div>
            )}
            
            {isEditing ? (
              <div style={{ marginBottom: '0.75rem', padding: '0.75rem', background: '#0f172a', border: '1px solid #334155', borderRadius: '0.5rem' }}>
                <div style={{ fontSize: '0.75rem', color: '#838C95', marginBottom: '0.25rem' }}>
                  Title <span style={{ color: '#D45D25' }}>*</span> required
                </div>
                <input type="text" value={editTitle} onChange={(e) => setEditTitle(e.target.value)} style={{ ...s.input, marginBottom: '0.5rem' }} />
                <textarea value={editDesc} onChange={(e) => setEditDesc(e.target.value)} placeholder="Tell us more... (optional)" style={{ ...s.textarea, minHeight: '80px', marginBottom: '0.5rem' }} />
                {renderNameChoice('edit')}
                <div style={{ display: 'flex', gap: '0.5rem' }}>
                  <button onClick={() => saveEdit(req)} disabled={busy || !editTitle.trim() || !nameReady('edit')}
                    style={{ ...s.btn, opacity: (busy || !editTitle.trim() || !nameReady('edit')) ? 0.5 : 1 }}>Save</button>
                  <button onClick={() => { setEditingId(null); clearNameChoice('edit'); }} style={s.btnSec}>Cancel</button>
                </div>
              </div>
            ) : req.description && (
              <div style={{ color: '#838C95', fontSize: '0.875rem', marginBottom: '0.5rem' }}><FormattedText text={req.description} /></div>
            )}
            {pollOptions[req.id] && pollOptions[req.id].length > 0 && (() => {
              const options = pollOptions[req.id];
              const counts = options.map(o => pollVotes[o.id] || 0);
              const totalVotes = counts.reduce((a, b) => a + b, 0);
              const myVote = myPollVote[req.id];
              return (
                <div style={{ marginBottom: '0.75rem' }}>
                  {options.map((opt, i) => {
                    const count = counts[i];
                    const pct = totalVotes > 0 ? Math.round((count / totalVotes) * 100) : 0;
                    const isMine = myVote === opt.id;
                    return (
                      <button
                        key={opt.id}
                        onClick={() => castPollVote(req.id, opt.id)}
                        disabled={!user}
                        style={{
                          position: 'relative',
                          display: 'block',
                          width: '100%',
                          textAlign: 'left',
                          background: '#334155',
                          border: isMine ? '2px solid #6882B6' : '2px solid transparent',
                          borderRadius: '0.375rem',
                          padding: '0.5rem 0.75rem',
                          marginBottom: '0.375rem',
                          cursor: user ? 'pointer' : 'default',
                          overflow: 'hidden'
                        }}
                      >
                        <div style={{
                          position: 'absolute', left: 0, top: 0, bottom: 0,
                          width: `${pct}%`, background: '#3B9B7320', zIndex: 0
                        }} />
                        <div style={{ position: 'relative', display: 'flex', justifyContent: 'space-between', fontSize: '0.875rem' }}>
                          <span>{isMine && '✓ '}{opt.option_text}</span>
                          <span style={{ color: '#838C95' }}>{count} {count === 1 ? 'vote' : 'votes'} ({pct}%)</span>
                        </div>
                      </button>
                    );
                  })}
                  {!user && <div style={{ fontSize: '0.75rem', color: '#838C95' }}>Log in to vote</div>}
                  {isAdmin && (
                    <div style={{ marginTop: '0.5rem' }}>
                      <button onClick={() => toggleBreakdown(req.id)} style={{ ...s.btnSec, fontSize: '0.75rem', padding: '0.25rem 0.5rem' }}>
                        {breakdownOpenFor === req.id ? 'Hide' : 'Show'} breakdown by role
                      </button>
                      {breakdownOpenFor === req.id && (
                        <div style={{ marginTop: '0.5rem', fontSize: '0.8rem', color: '#838C95' }}>
                          {!pollBreakdown[req.id] ? 'Loading...' : options.map(opt => {
                            const roleCounts = pollBreakdown[req.id][opt.id] || {};
                            const roleEntries = Object.entries(roleCounts);
                            return (
                              <div key={opt.id} style={{ marginBottom: '0.375rem' }}>
                                <strong style={{ color: '#e2e8f0' }}>{opt.option_text}:</strong>{' '}
                                {roleEntries.length === 0 ? 'no votes' : roleEntries.map(([role, count]) => `${role}: ${count}`).join(', ')}
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })()}

            {req.admin_response && (
              <div style={{ background: '#0f172a', padding: '0.75rem', borderRadius: '0.375rem', marginBottom: '0.5rem', fontSize: '0.875rem' }}>
                <span style={{ color: '#3B9B73', fontWeight: 'bold' }}>Admin:</span> {req.admin_response}
              </div>
            )}

            <div style={{ display: 'flex', gap: '1rem', alignItems: 'center', fontSize: '0.75rem', color: '#838C95', flexWrap: 'wrap' }}>
              <span>by {authorLabel(req)}{req.is_mine && ' (you)'}</span>
              <span>{new Date(req.created_at).toLocaleDateString()}{req.edited_at && ' · edited'}</span>
              <button
                onClick={() => setExpandedId(isExpanded ? null : req.id)}
                style={{ background: 'none', border: 'none', color: '#838C95', cursor: 'pointer', fontSize: '0.75rem' }}
              >
                💬 {commentCount} {isExpanded ? '▼' : '▶'}
              </button>

              {req.is_mine && !isEditing && (
                confirmTrashId === req.id ? (
                  <span style={{ display: 'inline-flex', gap: '0.5rem', alignItems: 'center', color: '#e2e8f0' }}>
                    Delete this? You can restore it for 30 days.
                    <button onClick={() => trashItem(req)} disabled={busy} style={{ ...s.btnSec, background: '#C35522', fontSize: '0.7rem', padding: '0.2rem 0.5rem' }}>Yes, delete</button>
                    <button onClick={() => setConfirmTrashId(null)} style={{ ...s.btnSec, fontSize: '0.7rem', padding: '0.2rem 0.5rem' }}>Cancel</button>
                  </span>
                ) : (
                  <>
                    <button onClick={() => startEdit(req)} style={smallLinkBtn}><i className="ti ti-pencil" aria-hidden="true"></i> Edit</button>
                    <button onClick={() => setConfirmTrashId(req.id)} style={smallLinkBtn}><i className="ti ti-trash" aria-hidden="true"></i> Delete</button>
                  </>
                )
              )}
              {!req.is_mine && renderReportLink('feature_requests', req.id, 'feedback')}

              {user && (
                <button
                  onClick={() => openLinkForm(req.id)}
                  style={{ background: 'none', border: 'none', color: '#838C95', cursor: 'pointer', fontSize: '0.75rem' }}
                  title={isAdmin ? 'Link this with related feedback' : 'Suggest that this is related to other feedback'}
                >
                  <i className="ti ti-link" aria-hidden="true"></i> {isAdmin ? 'Link related' : 'Suggest related'}
                </button>
              )}

              {isAdmin && req.group_id && (
                <button
                  onClick={() => unlinkRequest(req.id)}
                  disabled={linkBusy}
                  style={{ background: 'none', border: 'none', color: '#838C95', cursor: 'pointer', fontSize: '0.75rem' }}
                  title="Take this item out of its group"
                >
                  <i className="ti ti-unlink" aria-hidden="true"></i> Remove from group
                </button>
              )}

              {isAdmin && (
                <select
                  value={req.status}
                  onChange={(e) => updateStatus(req.id, e.target.value)}
                  style={{ ...s.select, padding: '0.25rem', fontSize: '0.7rem' }}
                >
                  <option value="open">Open</option>
                  <option value="planned">Planned</option>
                  <option value="done">Done</option>
                  <option value="declined">Declined</option>
                </select>
              )}
            </div>

            {renderReportForm('feature_requests', req.id, 'feedback')}

            {/* Admin: recategorize topics after the fact */}
            {isAdmin && topicOptions.length > 0 && (
              <div style={{ marginTop: '0.5rem' }}>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.3rem' }}>
                  {topicOptions.map(topic => {
                    const selected = reqTopics.includes(topic.value_key);
                    return (
                      <button
                        key={topic.value_key}
                        onClick={() => toggleRequestTopic(req.id, topic.value_key)}
                        style={{ ...s.topicChip(selected), padding: '0.2rem 0.5rem', fontSize: '0.7rem' }}
                      >
                        {selected ? '✓ ' : '+ '}{topic.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Suggested links waiting for an admin. Everyone can see them;
                only admins can accept (all of the items, or the ones they tick)
                or decline. */}
            {pendingForRequest(req.id).map(sg => {
              const items = suggestionItems(sg);
              const others = items.filter(id => id !== req.id);
              const pastDeclines = declinedAmong(items).filter(d => d.id !== sg.id);
              const picks = suggestionPicks[sg.id] || items;
              return (
                <div key={sg.id} style={{ marginTop: '0.75rem', padding: '0.6rem 0.75rem', background: '#0f172a', border: '1px dashed #6882B6', borderRadius: '0.5rem', fontSize: '0.8rem' }}>
                  <div style={{ color: '#e2e8f0' }}>
                    <i className="ti ti-link" style={{ color: '#6882B6' }} aria-hidden="true"></i>{' '}
                    Suggested as related to{' '}
                    {others.map((id, i) => (
                      <span key={id}>{i > 0 ? (i === others.length - 1 ? ' and ' : ', ') : ''}<strong>{getRequest(id)?.title || 'an item that no longer exists'}</strong></span>
                    ))}
                    <span style={{ color: '#838C95' }}> · by {authorLabel(sg)}{sg.is_mine && ' (you)'}, {new Date(sg.created_at).toLocaleDateString()}</span>
                  </div>
                  {sg.note && <div style={{ color: '#838C95', marginTop: '0.25rem' }}>"{sg.note}"</div>}
                  {!sg.is_mine && (
                    <div style={{ marginTop: '0.25rem' }}>{renderReportLink('feedback_link_suggestions', sg.id, 'suggestion')}</div>
                  )}
                  {renderReportForm('feedback_link_suggestions', sg.id, 'suggestion')}
                  {pastDeclines.length > 0 && (
                    <div style={{ color: '#838C95', marginTop: '0.25rem', fontStyle: 'italic' }}>
                      Declined before{describeDeclines(pastDeclines)}
                    </div>
                  )}
                  {isAdmin && items.length > 2 && decliningId !== sg.id && (
                    <div style={{ marginTop: '0.5rem' }}>
                      <div style={{ color: '#838C95', fontSize: '0.75rem', marginBottom: '0.25rem' }}>Link which of these?</div>
                      {items.map(id => (
                        <label key={id} style={{ display: 'flex', alignItems: 'center', gap: '0.375rem', cursor: 'pointer', color: '#e2e8f0', marginBottom: '0.15rem' }}>
                          <input
                            type="checkbox"
                            checked={picks.includes(id)}
                            onChange={() => setSuggestionPicks(prev => {
                              const cur = prev[sg.id] || items;
                              return { ...prev, [sg.id]: cur.includes(id) ? cur.filter(x => x !== id) : [...cur, id] };
                            })}
                          />
                          {getRequest(id)?.title || 'An item that no longer exists'}
                        </label>
                      ))}
                    </div>
                  )}
                  {isAdmin && (
                    decliningId === sg.id ? (
                      <div style={{ display: 'flex', gap: '0.5rem', marginTop: '0.5rem', flexWrap: 'wrap' }}>
                        <input
                          type="text"
                          placeholder="Why aren't these related? (optional)"
                          value={declineNote}
                          onChange={(e) => setDeclineNote(e.target.value)}
                          style={{ ...s.input, marginBottom: 0, flex: 1, minWidth: '12rem', padding: '0.4rem 0.6rem' }}
                        />
                        <button onClick={() => decideSuggestion(sg, false, declineNote)} disabled={linkBusy} style={{ ...s.btnSec, fontSize: '0.75rem', padding: '0.4rem 0.75rem' }}>Decline</button>
                        <button onClick={() => { setDecliningId(null); setDeclineNote(''); }} style={{ ...s.btnSec, fontSize: '0.75rem', padding: '0.4rem 0.75rem' }}>Cancel</button>
                      </div>
                    ) : (
                      <div style={{ display: 'flex', gap: '0.5rem', marginTop: '0.5rem' }}>
                        <button
                          onClick={() => decideSuggestion(sg, true)}
                          disabled={linkBusy || picks.length < 2}
                          style={{ ...s.btn, fontSize: '0.75rem', padding: '0.3rem 0.75rem', opacity: (linkBusy || picks.length < 2) ? 0.5 : 1 }}
                        >
                          {picks.length < items.length ? `Link these ${picks.length}` : 'Link them'}
                        </button>
                        <button onClick={() => { setDecliningId(sg.id); setDeclineNote(''); }} disabled={linkBusy} style={{ ...s.btnSec, fontSize: '0.75rem', padding: '0.3rem 0.75rem' }}>Not related</button>
                      </div>
                    )
                  )}
                </div>
              );
            })}

            {/* Link (admins) or suggest (everyone else signed in), picking any
                number of other items. The list narrows as you type; picked
                items show as removable chips in a fixed-height area, so the
                form doesn't grow with each pick (Style Guide). */}
            {linkFormFor === req.id && user && (() => {
              const term = linkSearch.trim().toLowerCase();
              const matches = requests
                .filter(r => r.id !== req.id && !inSameGroup(r.id, req.id) && !linkTargets.includes(r.id))
                .filter(r => !term || r.title.toLowerCase().includes(term))
                .sort((a, b) => a.title.localeCompare(b.title));
              const chosen = [req.id, ...linkTargets];
              const samePending = !isAdmin && linkTargets.length > 0 ? samePendingSet(chosen) : null;
              const declines = linkTargets.length > 0 ? declinedAmong(chosen) : [];
              const blocked = linkTargets.length === 0 || linkBusy || !!samePending || (!isAdmin && !nameReady('link'));
              return (
                <div style={{ marginTop: '0.75rem', padding: '0.75rem', background: '#0f172a', border: '1px solid #334155', borderRadius: '0.5rem' }}>
                  <div style={{ fontSize: '0.8rem', color: '#e2e8f0', marginBottom: '0.5rem' }}>
                    {isAdmin ? 'Link this with:' : 'Which feedback looks related to this one? Pick as many as apply.'}
                  </div>
                  <div style={{ minHeight: '2rem', maxHeight: '4.5rem', overflowY: 'auto', display: 'flex', flexWrap: 'wrap', gap: '0.375rem', alignContent: 'flex-start', marginBottom: '0.5rem', padding: '0.25rem', border: '1px dashed #334155', borderRadius: '0.375rem' }}>
                    {linkTargets.length === 0 && <span style={{ fontSize: '0.75rem', color: '#838C95', padding: '0.2rem 0.25rem' }}>Nothing picked yet</span>}
                    {linkTargets.map(id => (
                      <button
                        key={id}
                        onClick={() => setLinkTargets(prev => prev.filter(x => x !== id))}
                        style={{ ...s.topicChip(true), fontSize: '0.7rem', padding: '0.2rem 0.5rem' }}
                        title="Remove"
                      >
                        {getRequest(id)?.title} ✕
                      </button>
                    ))}
                  </div>
                  <input
                    type="text"
                    placeholder="Type to find feedback..."
                    value={linkSearch}
                    onChange={(e) => setLinkSearch(e.target.value)}
                    style={{ ...s.input, marginBottom: '0.25rem', padding: '0.5rem 0.6rem' }}
                  />
                  <div style={{ maxHeight: '10rem', overflowY: 'auto', border: '1px solid #334155', borderRadius: '0.375rem', marginBottom: '0.5rem' }}>
                    {matches.length === 0 && <div style={{ fontSize: '0.75rem', color: '#838C95', padding: '0.4rem 0.6rem' }}>No matching feedback</div>}
                    {matches.map(r => (
                      <button
                        key={r.id}
                        onClick={() => setLinkTargets(prev => [...prev, r.id])}
                        style={{ display: 'block', width: '100%', textAlign: 'left', background: 'none', border: 'none', borderBottom: '1px solid #1e293b', color: '#e2e8f0', cursor: 'pointer', fontSize: '0.8rem', padding: '0.4rem 0.6rem' }}
                      >
                        + {r.title}{r.group_id && groups[r.group_id] ? <span style={{ color: '#838C95' }}> (already in a group)</span> : ''}
                      </button>
                    ))}
                  </div>
                  {samePending && (
                    <div style={{ fontSize: '0.75rem', color: '#838C95', marginBottom: '0.5rem' }}>
                      These are already suggested together and waiting for an admin.
                    </div>
                  )}
                  {declines.length > 0 && (
                    <div style={{ fontSize: '0.75rem', color: '#838C95', marginBottom: '0.5rem', fontStyle: 'italic' }}>
                      An admin decided some of these weren't related{describeDeclines(declines)}.
                      {!isAdmin && ' You can still suggest them again.'}
                    </div>
                  )}
                  {isAdmin && (
                    <input
                      type="text"
                      placeholder={(() => {
                        const g = groups[req.group_id] || linkTargets.map(id => groups[getRequest(id)?.group_id]).find(Boolean);
                        return g?.name ? `Group name (currently "${g.name}")` : 'Group name (optional)';
                      })()}
                      value={linkName}
                      onChange={(e) => setLinkName(e.target.value)}
                      style={{ ...s.input, marginBottom: '0.5rem', padding: '0.5rem 0.6rem' }}
                    />
                  )}
                  <textarea
                    placeholder={isAdmin ? 'Why are these linked? (optional)' : 'Why do these look related? (optional)'}
                    value={linkNote}
                    onChange={(e) => setLinkNote(e.target.value)}
                    style={{ ...s.textarea, minHeight: '60px', marginBottom: '0.5rem' }}
                  />
                  {!isAdmin && renderNameChoice('link')}
                  <div style={{ display: 'flex', gap: '0.5rem' }}>
                    <button onClick={() => submitLink(req.id)} disabled={blocked} style={{ ...s.btn, opacity: blocked ? 0.5 : 1 }}>
                      {isAdmin ? 'Link' : 'Suggest'}{linkTargets.length > 0 ? ` (${linkTargets.length + 1} items)` : ''}
                    </button>
                    <button onClick={() => setLinkFormFor(null)} style={s.btnSec}>Cancel</button>
                  </div>
                </div>
              );
            })()}

            {isExpanded && (
              <div style={{ marginTop: '1rem', paddingTop: '1rem', borderTop: '1px solid #334155' }}>
                {commentCount === 0 && (
                  <p style={{ color: '#838C95', fontSize: '0.875rem', fontStyle: 'italic' }}>No comments yet</p>
                )}

                {reqComments.map(c => {
                  // In the trash: only its author sees it, here in place.
                  // Removed by an admin after a report: only its author sees this.
                  if (c.removed_at) {
                    return (
                      <div key={c.id} style={{ marginBottom: '0.75rem', fontSize: '0.8rem', color: '#838C95', fontStyle: 'italic', padding: '0.4rem 0.6rem', border: '1px dashed #C3552288', borderRadius: '0.375rem' }}>
                        <i className="ti ti-flag" aria-hidden="true"></i> Your comment was removed by an admin after it was reported. Only you can see this note.
                      </div>
                    );
                  }
                  if (c.deleted_at) {
                    return (
                      <div key={c.id} style={{ marginBottom: '0.75rem', fontSize: '0.8rem', color: '#838C95', fontStyle: 'italic', padding: '0.4rem 0.6rem', border: '1px dashed #334155', borderRadius: '0.375rem' }}>
                        <i className="ti ti-trash" aria-hidden="true"></i> Your comment was deleted · {daysLeft(c.deleted_at)} days left to restore
                        {' · '}
                        <button onClick={() => restoreComment(c)} disabled={busy} style={{ ...smallLinkBtn, color: '#6882B6', textDecoration: 'underline', fontStyle: 'normal' }}>Restore</button>
                        <div style={{ marginTop: '0.25rem', opacity: 0.7 }}>"{c.comment}"</div>
                      </div>
                    );
                  }
                  const editingThis = editingCommentId === c.id;
                  return (
                    <div key={c.id} style={{ marginBottom: '0.75rem', fontSize: '0.875rem' }}>
                      {c.as_admin ? (
                        <span style={{ fontWeight: 'bold', color: '#3B9B73' }}>
                          Admin <span style={{ fontSize: '0.65rem', padding: '0.1rem 0.4rem', borderRadius: '0.25rem', background: '#3B9B7320', color: '#3B9B73', textTransform: 'uppercase', marginLeft: '0.25rem' }}>Team</span>
                        </span>
                      ) : (
                        <span style={{ fontWeight: 'bold', color: '#3B9B73' }}>{authorLabel(c)}</span>
                      )}
                      {c.is_mine && <span style={{ color: '#838C95' }}> (you)</span>}
                      <span style={{ color: '#838C95', marginLeft: '0.5rem' }}>{new Date(c.created_at).toLocaleDateString()}{c.edited_at && ' · edited'}</span>
                      {!c.is_mine && <span style={{ marginLeft: '0.75rem' }}>{renderReportLink('feature_comments', c.id, 'comment')}</span>}
                      {c.is_mine && !editingThis && (
                        confirmTrashId === c.id ? (
                          <span style={{ marginLeft: '0.5rem', fontSize: '0.75rem', display: 'inline-flex', gap: '0.4rem', alignItems: 'center' }}>
                            Delete this comment?
                            <button onClick={() => trashComment(c)} disabled={busy} style={{ ...s.btnSec, background: '#C35522', fontSize: '0.7rem', padding: '0.15rem 0.45rem' }}>Yes, delete</button>
                            <button onClick={() => setConfirmTrashId(null)} style={{ ...s.btnSec, fontSize: '0.7rem', padding: '0.15rem 0.45rem' }}>Cancel</button>
                          </span>
                        ) : (
                          <span style={{ marginLeft: '0.75rem', display: 'inline-flex', gap: '0.6rem' }}>
                            <button onClick={() => startEditComment(c)} style={smallLinkBtn}><i className="ti ti-pencil" aria-hidden="true"></i> Edit</button>
                            <button onClick={() => setConfirmTrashId(c.id)} style={smallLinkBtn}><i className="ti ti-trash" aria-hidden="true"></i> Delete</button>
                          </span>
                        )
                      )}
                      {editingThis ? (
                        <div style={{ marginTop: '0.4rem' }}>
                          <textarea value={editCommentText} onChange={(e) => setEditCommentText(e.target.value)} style={{ ...s.textarea, minHeight: '60px', marginBottom: '0.5rem' }} />
                          {!c.as_admin && renderNameChoice('editComment')}
                          <div style={{ display: 'flex', gap: '0.5rem' }}>
                            <button onClick={() => saveEditComment(c)} disabled={busy || !editCommentText.trim() || (!c.as_admin && !nameReady('editComment'))}
                              style={{ ...s.btn, fontSize: '0.8rem', padding: '0.35rem 0.75rem', opacity: (busy || !editCommentText.trim() || (!c.as_admin && !nameReady('editComment'))) ? 0.5 : 1 }}>Save</button>
                            <button onClick={() => { setEditingCommentId(null); clearNameChoice('editComment'); }} style={{ ...s.btnSec, fontSize: '0.8rem', padding: '0.35rem 0.75rem' }}>Cancel</button>
                          </div>
                        </div>
                      ) : (
                        <p style={{ marginTop: '0.25rem', color: '#e2e8f0' }}>{c.comment}</p>
                      )}
                      {renderReportForm('feature_comments', c.id, 'comment')}
                    </div>
                  );
                })}

                {user ? (() => {
                  const asAdmin = isAdmin && commentAsAdmin;
                  const blockedComment = !newComment.trim() || busy || (!asAdmin && !nameReady('comment'));
                  return (
                    <div style={{ marginTop: '0.75rem' }}>
                      <div style={{ display: 'flex', gap: '0.5rem', marginBottom: '0.4rem' }}>
                        <input
                          type="text"
                          placeholder="Add a comment..."
                          value={expandedId === req.id ? newComment : ''}
                          onChange={(e) => setNewComment(e.target.value)}
                          onKeyDown={(e) => e.key === 'Enter' && !blockedComment && addComment(req.id)}
                          style={{ ...s.input, marginBottom: 0, flex: 1 }}
                        />
                        <button onClick={() => addComment(req.id)} disabled={blockedComment} style={{ ...s.btn, opacity: blockedComment ? 0.5 : 1 }}>Post</button>
                      </div>
                      {isAdmin && (
                        <label style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', fontSize: '0.75rem', color: '#838C95', cursor: 'pointer', marginBottom: '0.35rem' }}>
                          <input type="checkbox" checked={commentAsAdmin} onChange={(e) => setCommentAsAdmin(e.target.checked)} />
                          Comment as Admin (shows "Admin" instead of you)
                        </label>
                      )}
                      {!asAdmin && renderNameChoice('comment')}
                    </div>
                  );
                })() : (
                  <p style={{ color: '#838C95', fontSize: '0.875rem', marginTop: '0.75rem' }}>
                    <Link href="/?login=true" style={{ color: '#3B9B73' }}>Log in</Link> to comment
                  </p>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    );
  };

  // A group of linked feedback: its name and why it was linked, then each
  // item as its usual card. Every item keeps its own status, votes and comments.
  const renderGroup = (block) => {
    const group = groups[block.groupId];
    const total = groupSize(block.groupId);
    const hidden = total - block.members.length;
    const topVotes = Math.max(...requests.filter(r => r.group_id === block.groupId).map(r => getVoteCount(r.id)));
    const editing = editingGroupId === block.groupId;
    return (
      <div key={block.key} style={{ borderLeft: '3px solid #6882B6', background: '#6882B60D', borderRadius: '0.75rem', padding: '0.75rem 0.75rem 0.01rem 0.75rem', marginBottom: '1rem' }}>
        <div style={{ marginBottom: '0.75rem' }}>
          {editing ? (
            <div>
              <input
                type="text"
                placeholder="Group name (optional)"
                value={groupNameDraft}
                onChange={(e) => setGroupNameDraft(e.target.value)}
                style={{ ...s.input, marginBottom: '0.5rem', padding: '0.5rem 0.6rem' }}
              />
              <textarea
                placeholder="Why are these linked? (optional)"
                value={groupDescDraft}
                onChange={(e) => setGroupDescDraft(e.target.value)}
                style={{ ...s.textarea, minHeight: '60px', marginBottom: '0.5rem' }}
              />
              <div style={{ display: 'flex', gap: '0.5rem' }}>
                <button onClick={() => saveGroup(block.groupId)} disabled={linkBusy} style={{ ...s.btn, fontSize: '0.8rem', padding: '0.35rem 0.75rem' }}>Save</button>
                <button onClick={() => setEditingGroupId(null)} style={{ ...s.btnSec, fontSize: '0.8rem', padding: '0.35rem 0.75rem' }}>Cancel</button>
              </div>
            </div>
          ) : (
            <>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                <i className="ti ti-link" style={{ color: '#6882B6' }} aria-hidden="true"></i>
                <span style={{ fontWeight: 'bold', color: '#e2e8f0' }}>{group?.name || 'Related feedback'}</span>
                <span style={{ fontSize: '0.75rem', color: '#838C95' }}>
                  {total} linked items · most votes: {topVotes}
                  {hidden > 0 && ` · ${hidden} hidden by your filters`}
                </span>
                {isAdmin && (
                  <button onClick={() => startEditGroup(group)} style={{ background: 'none', border: 'none', color: '#838C95', cursor: 'pointer', fontSize: '0.75rem' }}>
                    <i className="ti ti-pencil" aria-hidden="true"></i> Edit
                  </button>
                )}
              </div>
              {group?.description && (
                <div style={{ color: '#838C95', fontSize: '0.8rem', marginTop: '0.25rem' }}><FormattedText text={group.description} /></div>
              )}
            </>
          )}
        </div>
        {block.members.map(renderCard)}
      </div>
    );
  };

  if (loading) {
    return <div style={{ ...s.container, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>Loading...</div>;
  }

  return (
    <div style={s.container}>
      
      <div style={s.wrapper}>
        <div style={s.header}>
          <h1 style={{ ...s.title, fontFamily: "'Gloria Hallelujah', cursive" }}><i className="ti ti-message-2" aria-hidden="true"></i> Feedback</h1>
          <p style={s.subtitle}>Share feedback, vote on ideas, and weigh in when we need your input</p>
        </div>

        {user ? (
          showNewForm ? (
            <div style={{ ...s.card, padding: '1rem', marginBottom: '1.5rem' }}>
              <h3 style={{ fontWeight: 'bold', marginBottom: '0.75rem' }}>Submit Feedback</h3>
              
              <div style={{ display: 'flex', gap: '0.5rem', marginBottom: '0.75rem', flexWrap: 'wrap' }}>
                {[...POSTABLE_TYPES, ...(isAdmin ? ADMIN_ONLY_TYPES : [])].map(t => (
                  <button 
                    key={t} 
                    onClick={() => setNewType(t)}
                    style={{
                      ...s.btnSec,
                      flex: 1,
                      background: newType === t ? `${typeLabels[t].color}20` : '#334155',
                      border: newType === t ? `2px solid ${typeLabels[t].color}` : '2px solid transparent',
                      color: newType === t ? typeLabels[t].color : '#838C95'
                    }}
                  >
                    <i className={`ti ti-${typeLabels[t].icon}`} style={{ fontSize: '0.9em' }} aria-hidden="true"></i> {typeLabels[t].label}
                  </button>
                ))}
              </div>
              
              <div style={{ fontSize: '0.75rem', color: '#838C95', marginBottom: '0.25rem' }}>
                Title <span style={{ color: '#D45D25' }}>*</span> required
              </div>
              <input
                type="text"
                placeholder={newType === 'bug' ? "What's the bug?" : newType === 'improvement' ? "What could be better?" : newType === 'needs_input' ? "What's the idea we need to think through?" : "What's your idea?"}
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                style={s.input}
              />
              <textarea
                placeholder={newType === 'needs_input' ? "Describe the idea, the issue it raises, and what input or thoughts you're looking for..." : "Tell us more... (optional)"}
                value={newDescription}
                onChange={(e) => setNewDescription(e.target.value)}
                style={s.textarea}
              />
              <div style={{ fontSize: '0.75rem', color: '#838C95', marginTop: '-0.5rem', marginBottom: '0.75rem' }}>
                Formatting supported: **bold**, *italic*, # heading, ## subheading, - bullet list
              </div>
              {newDescription.trim() && (
                <div style={{ background: '#0f172a', border: '1px solid #334155', borderRadius: '0.5rem', padding: '0.75rem', marginBottom: '0.75rem' }}>
                  <div style={{ fontSize: '0.7rem', color: '#838C95', textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: '0.5rem' }}>Preview</div>
                  <div style={{ color: '#e2e8f0', fontSize: '0.875rem' }}><FormattedText text={newDescription} /></div>
                </div>
              )}

              {/* Topics (optional) */}
              {topicOptions.length > 0 && (
                <div style={{ marginBottom: '0.75rem' }}>
                  <div style={{ fontSize: '0.75rem', color: '#838C95', marginBottom: '0.5rem' }}>
                    What part of the platform is this about? (optional, pick any that apply)
                  </div>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.375rem' }}>
                    {topicOptions.map(topic => {
                      const selected = newTopics.includes(topic.value_key);
                      return (
                        <button
                          key={topic.value_key}
                          type="button"
                          onClick={() => setNewTopics(prev => selected ? prev.filter(t => t !== topic.value_key) : [...prev, topic.value_key])}
                          style={s.topicChip(selected)}
                        >
                          {selected ? '✓ ' : ''}{topic.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {newType === 'needs_input' && (
                <div style={{ marginBottom: '0.75rem' }}>
                  <div style={{ fontSize: '0.75rem', color: '#838C95', marginBottom: '0.5rem' }}>
                    Optional: add options for people to vote on
                  </div>
                  {newOptions.map((opt, i) => (
                    <div key={i} style={{ display: 'flex', gap: '0.5rem', marginBottom: '0.5rem' }}>
                      <input
                        type="text"
                        placeholder={`Option ${i + 1}`}
                        value={opt}
                        onChange={(e) => setNewOptions(prev => prev.map((o, idx) => idx === i ? e.target.value : o))}
                        style={{ ...s.input, marginBottom: 0 }}
                      />
                      {newOptions.length > 2 && (
                        <button
                          onClick={() => setNewOptions(prev => prev.filter((_, idx) => idx !== i))}
                          style={{ ...s.btnSec, padding: '0.5rem 0.75rem' }}
                        >✕</button>
                      )}
                    </div>
                  ))}
                  <button onClick={() => setNewOptions(prev => [...prev, ''])} style={{ ...s.btnSec, fontSize: '0.8rem' }}>
                    + Add another option
                  </button>
                </div>
              )}
              {renderNameChoice('new')}
              <div style={{ display: 'flex', gap: '0.5rem' }}>
                <button onClick={submitIdea} disabled={!newTitle.trim() || submitting || !nameReady('new')} style={{ ...s.btn, opacity: (newTitle.trim() && !submitting && nameReady('new')) ? 1 : 0.5 }}>{submitting ? 'Submitting...' : 'Submit'}</button>
                <button onClick={() => { setShowNewForm(false); setNewTitle(''); setNewDescription(''); setNewType('feature'); setNewOptions(['', '']); setNewTopics([]); clearNameChoice('new'); }} style={s.btnSec}>Cancel</button>
              </div>
            </div>
          ) : (
            <button onClick={() => setShowNewForm(true)} style={{ ...s.btn, marginBottom: '1.5rem' }}>+ Submit Feedback</button>
          )
        ) : (
          <div style={{ ...s.card, padding: '1rem', marginBottom: '1.5rem', textAlign: 'center' }}>
            <Link href="/?login=true" style={{ color: '#3B9B73' }}>Log in</Link> to submit ideas and vote
          </div>
        )}

        {/* Type filter - these are filters within one list (an "All" option
            already shows everything), not a switch to a different view, so
            they stay as standalone chips rather than a connected segmented
            control - per the style guide's distinction between the two. */}
        <div style={{ display: 'flex', gap: '0.5rem', marginBottom: '1rem', flexWrap: 'wrap' }}>
          <button 
            onClick={() => setTypeFilter('all')} 
            style={{ 
              ...s.btnSec, 
              background: typeFilter === 'all' ? '#256B45' : '#334155',
              fontWeight: typeFilter === 'all' ? '600' : '400'
            }}
          >
            All ({requests.filter(matchesNonTypeFilters).length})
          </button>
          {[...POSTABLE_TYPES, ...ADMIN_ONLY_TYPES].map(t => (
            <button 
              key={t} 
              onClick={() => setTypeFilter(t)}
              style={{ 
                ...s.btnSec, 
                background: typeFilter === t ? `${typeFillColors[t]}` : '#334155',
                fontWeight: typeFilter === t ? '600' : '400'
              }}
            >
              <i className={`ti ti-${typeLabels[t].icon}`} style={{ fontSize: '0.9em' }} aria-hidden="true"></i> {typeLabels[t].label}
              {' '}({countForType(t)})
            </button>
          ))}
        </div>

        {/* Filters - collapsible by default, matching the pattern. Status is
            now checkboxes (multi-select - someone may want "everything not
            done" = Open + Planned together); Topic keeps its chip UI but
            now has a real any/all toggle, since a submission can span
            several topics. Sort isn't a filter (doesn't include/exclude
            anything) so it stays outside, always visible. */}
        <div style={{ marginBottom: '1rem' }}>
          <div style={{ display: 'flex', gap: '0.75rem', alignItems: 'center', flexWrap: 'wrap', marginBottom: '0.5rem' }}>
            <button
              onClick={() => setFiltersExpanded(!filtersExpanded)}
              style={{ ...s.btnSec, display: 'flex', alignItems: 'center', gap: '0.375rem' }}
            >
              <span>Filter{filtersChanged ? ` (${statusFilters.length + topicFilter.length + mineFilters.length + relatedFilters.length})` : ''}</span>
              <i className={`ti ti-chevron-${filtersExpanded ? 'up' : 'down'}`} aria-hidden="true"></i>
            </button>
            <select value={sortBy} onChange={(e) => setSortBy(e.target.value)} style={{ ...s.select, marginBottom: 0 }}>
              <option value="votes">Most Votes</option>
              <option value="recent">Most Recent</option>
            </select>
            <span style={{ color: '#838C95', fontSize: '0.875rem' }}>{filteredRequests.length} items</span>
            {user && !selectMode && (
              <button onClick={() => setSelectMode(true)} style={{ ...s.btnSec, display: 'flex', alignItems: 'center', gap: '0.375rem' }}>
                <i className="ti ti-link" aria-hidden="true"></i> {isAdmin ? 'Select items to link' : 'Select related items'}
              </button>
            )}
          </div>
          {filtersExpanded && (
            <div style={{ ...s.card, padding: '0.75rem' }}>
              <div style={{ marginBottom: '0.75rem' }}>
                <div style={{ fontSize: '0.7rem', color: '#838C95', textTransform: 'uppercase', marginBottom: '0.375rem' }}>Status</div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem' }}>
                  {['open', 'planned', 'done', 'declined'].map(st => (
                    <label key={st} style={{ display: 'flex', alignItems: 'center', gap: '0.3rem', fontSize: '0.8rem', cursor: 'pointer' }}>
                      <input
                        type="checkbox"
                        checked={statusFilters.includes(st)}
                        onChange={() => setStatusFilters(prev => prev.includes(st) ? prev.filter(v => v !== st) : [...prev, st])}
                      />
                      {st.charAt(0).toUpperCase() + st.slice(1)}
                    </label>
                  ))}
                </div>
              </div>
              {topicOptions.length > 0 && (
                <div style={{ marginBottom: '0.75rem' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.375rem' }}>
                    <div style={{ fontSize: '0.7rem', color: '#838C95', textTransform: 'uppercase' }}>Topic</div>
                    <div style={{ display: 'flex', gap: '0.5rem', fontSize: '0.75rem' }}>
                      <label style={{ display: 'flex', alignItems: 'center', gap: '0.25rem', cursor: 'pointer' }}>
                        <input type="radio" name="topicFilterMode" checked={topicFilterMode === 'any'} onChange={() => setTopicFilterMode('any')} /> any
                      </label>
                      <label style={{ display: 'flex', alignItems: 'center', gap: '0.25rem', cursor: 'pointer' }}>
                        <input type="radio" name="topicFilterMode" checked={topicFilterMode === 'all'} onChange={() => setTopicFilterMode('all')} /> all
                      </label>
                    </div>
                  </div>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.375rem' }}>
                    {[...topicOptions, { value_key: NO_TOPIC, label: 'No topic' }].map(topic => {
                      const selected = topicFilter.includes(topic.value_key);
                      return (
                        <button
                          key={topic.value_key}
                          onClick={() => setTopicFilter(prev => selected ? prev.filter(t => t !== topic.value_key) : [...prev, topic.value_key])}
                          style={s.topicChip(selected)}
                        >
                          {selected ? '✓ ' : ''}{topic.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
              {renderCheckGroup('Related', 'relatedMode', [
                { value: 'linked', label: 'Linked' },
                { value: 'unlinked', label: 'Not linked' },
                { value: 'suggested', label: 'Suggestion waiting' }
              ], relatedFilters, setRelatedFilters, relatedMode, setRelatedMode)}
              {user && (
                <div style={{ marginTop: '0.75rem', paddingTop: '0.75rem', borderTop: '1px solid #334155' }}>
                  {renderCheckGroup('Mine', 'mineMode', [
                    { value: 'posted', label: 'Posted by me' },
                    { value: 'voted', label: 'I voted for' },
                    { value: 'commented', label: 'I commented on' }
                  ], mineFilters, setMineFilters, mineMode, setMineMode)}
                </div>
              )}
              {(statusFilters.length > 0 || topicFilter.length > 0 || mineFilters.length > 0 || relatedFilters.length > 0) && (
                <button
                  onClick={() => { setStatusFilters([]); setTopicFilter([]); setMineFilters([]); setRelatedFilters([]); }}
                  style={{ ...s.btnSec, marginTop: '0.75rem', width: '100%', fontSize: '0.8rem' }}
                >Clear all filters</button>
              )}
            </div>
          )}
        </div>

        {/* Tick several items and link them (admins) or suggest them as
            related (everyone else signed in). Linking items already in
            different groups combines those groups into one. */}
        {user && selectMode && (() => {
          const samePending = !isAdmin && selectedIds.length >= 2 ? samePendingSet(selectedIds) : null;
          const declines = selectedIds.length >= 2 ? declinedAmong(selectedIds) : [];
          const blocked = selectedIds.length < 2 || linkBusy || !!samePending || (!isAdmin && !nameReady('bulk'));
          return (
            <div style={{ ...s.card, padding: '0.75rem', border: '1px solid #6882B6', position: 'sticky', top: '4.5rem', zIndex: 20 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap', marginBottom: '0.5rem' }}>
                <span style={{ fontSize: '0.875rem', color: '#e2e8f0' }}>
                  <i className="ti ti-link" style={{ color: '#6882B6' }} aria-hidden="true"></i>{' '}
                  {selectedIds.length === 0
                    ? (isAdmin ? 'Tick the items you want to link' : 'Tick the items that look related')
                    : `${selectedIds.length} selected`}
                  {selectedIds.length === 1 && ' - pick at least one more'}
                </span>
                {selectedIds.length > 0 && (
                  <button onClick={() => setSelectedIds([])} style={{ background: 'none', border: 'none', color: '#838C95', cursor: 'pointer', fontSize: '0.75rem' }}>Clear selection</button>
                )}
              </div>
              {samePending && (
                <div style={{ fontSize: '0.75rem', color: '#838C95', marginBottom: '0.5rem' }}>
                  These items are already suggested together and waiting for an admin.
                </div>
              )}
              {declines.length > 0 && (
                <div style={{ fontSize: '0.75rem', color: '#838C95', marginBottom: '0.5rem', fontStyle: 'italic' }}>
                  An admin decided some of these weren't related{describeDeclines(declines)}.
                  {!isAdmin && ' You can still suggest them again.'}
                </div>
              )}
              {isAdmin && (
                <input
                  type="text"
                  placeholder="Group name (optional)"
                  value={bulkName}
                  onChange={(e) => setBulkName(e.target.value)}
                  style={{ ...s.input, marginBottom: '0.5rem', padding: '0.5rem 0.6rem' }}
                />
              )}
              <textarea
                placeholder={isAdmin ? 'Why are these linked? (optional)' : 'Why do these look related? (optional)'}
                value={bulkNote}
                onChange={(e) => setBulkNote(e.target.value)}
                style={{ ...s.textarea, minHeight: '50px', marginBottom: '0.5rem' }}
              />
              {!isAdmin && renderNameChoice('bulk')}
              <div style={{ display: 'flex', gap: '0.5rem' }}>
                <button onClick={linkSelected} disabled={blocked} style={{ ...s.btn, opacity: blocked ? 0.5 : 1 }}>
                  {isAdmin ? 'Link selected' : 'Suggest selected'}
                </button>
                <button onClick={stopSelecting} style={s.btnSec}>Cancel</button>
              </div>
            </div>
          );
        })()}

        {blocks.map(block => (block.groupId ? renderGroup(block) : renderCard(block.members[0])))}

        {filteredRequests.length === 0 && (
          <div style={{ textAlign: 'center', padding: '3rem', color: '#838C95' }}>
            <p>No ideas yet. Be the first to suggest something!</p>
          </div>
        )}

        {/* The trash: deleted feedback can be restored for 30 days, then it's
            gone for good. Only the person who posted it can see or restore it. */}
        {/* Things of mine an admin removed after a report. Only I see these,
            and they can't be edited or restored. */}
        {user && (removedMine.length > 0 || suggestions.some(sg => sg.removed_at && sg.is_mine)) && (() => {
          const removedSuggestions = suggestions.filter(sg => sg.removed_at && sg.is_mine);
          return (
            <div style={{ marginTop: '2rem' }}>
              <button onClick={() => setShowRemoved(!showRemoved)} style={{ ...s.btnSec, display: 'flex', alignItems: 'center', gap: '0.375rem' }}>
                <i className="ti ti-flag" aria-hidden="true"></i>
                Removed by an admin ({removedMine.length + removedSuggestions.length})
                <i className={`ti ti-chevron-${showRemoved ? 'up' : 'down'}`} aria-hidden="true"></i>
              </button>
              {showRemoved && (
                <div style={{ ...s.card, padding: '0.75rem', marginTop: '0.5rem' }}>
                  <p style={{ color: '#838C95', fontSize: '0.8rem', margin: '0 0 0.75rem' }}>
                    After someone reported these, a platform health admin decided to take them off the Feedback page. Nobody else can see them, and they can't be edited or restored. Only you can see this list.
                  </p>
                  {removedMine.map(r => (
                    <div key={r.id} style={{ padding: '0.5rem 0', borderTop: '1px solid #334155', fontSize: '0.875rem' }}>
                      <div style={{ color: '#e2e8f0' }}>{r.title}</div>
                      <div style={{ color: '#838C95', fontSize: '0.75rem' }}>Your feedback · removed {new Date(r.removed_at).toLocaleDateString()}</div>
                    </div>
                  ))}
                  {removedSuggestions.map(sg => (
                    <div key={sg.id} style={{ padding: '0.5rem 0', borderTop: '1px solid #334155', fontSize: '0.875rem' }}>
                      <div style={{ color: '#e2e8f0' }}>{sg.note ? `"${sg.note}"` : 'Suggested link'}</div>
                      <div style={{ color: '#838C95', fontSize: '0.75rem' }}>
                        Your suggestion linking {suggestionItems(sg).map(id => getRequest(id)?.title).filter(Boolean).join(', ') || 'feedback items'} · removed {new Date(sg.removed_at).toLocaleDateString()}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          );
        })()}

        {user && trashed.length > 0 && (
          <div style={{ marginTop: '2rem' }}>
            <button onClick={() => setShowTrash(!showTrash)} style={{ ...s.btnSec, display: 'flex', alignItems: 'center', gap: '0.375rem' }}>
              <i className="ti ti-trash" aria-hidden="true"></i>
              Your deleted feedback ({trashed.length})
              <i className={`ti ti-chevron-${showTrash ? 'up' : 'down'}`} aria-hidden="true"></i>
            </button>
            {showTrash && (
              <div style={{ ...s.card, padding: '0.75rem', marginTop: '0.5rem' }}>
                <p style={{ color: '#838C95', fontSize: '0.8rem', margin: '0 0 0.75rem' }}>
                  Deleted feedback stays here for 30 days in case you change your mind, then it's removed for good, with its comments and votes. Only you can see it here.
                </p>
                {trashed.map(r => (
                  <div key={r.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.75rem', padding: '0.5rem 0', borderTop: '1px solid #334155', fontSize: '0.875rem' }}>
                    <div>
                      <div style={{ color: '#e2e8f0' }}>{r.title}</div>
                      <div style={{ color: '#838C95', fontSize: '0.75rem' }}>
                        Deleted {new Date(r.deleted_at).toLocaleDateString()} · {daysLeft(r.deleted_at)} days left
                      </div>
                    </div>
                    <button onClick={() => restoreItem(r)} disabled={busy} style={{ ...s.btnSec, fontSize: '0.8rem', padding: '0.35rem 0.75rem', whiteSpace: 'nowrap' }}>Restore</button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
