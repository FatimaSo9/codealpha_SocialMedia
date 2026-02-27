// ── State ────────────────────────────────────────────────────────────
let token = localStorage.getItem('token');
let currentUser = null;
let currentPostId = null;

const $ = (id) => document.getElementById(id);

// ── API Helper ──────────────────────────────────────────────────────
async function api(url, options = {}) {
  const headers = { ...options.headers };
  if (token) headers['Authorization'] = `Bearer ${token}`;
  if (!(options.body instanceof FormData)) {
    headers['Content-Type'] = 'application/json';
    if (options.body && typeof options.body === 'object') {
      options.body = JSON.stringify(options.body);
    }
  }
  const res = await fetch(url, { ...options, headers });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Something went wrong');
  return data;
}

// ── Init ────────────────────────────────────────────────────────────
async function init() {
  if (token) {
    try {
      currentUser = await api('/api/auth/me');
      showApp();
      navigate('feed');
    } catch {
      logout();
    }
  }
}

// ── Auth ────────────────────────────────────────────────────────────
function showLogin() {
  $('loginForm').classList.remove('hidden');
  $('registerForm').classList.add('hidden');
  $('authError').classList.add('hidden');
}

function showRegister() {
  $('loginForm').classList.add('hidden');
  $('registerForm').classList.remove('hidden');
  $('authError').classList.add('hidden');
}

function showAuthError(msg) {
  $('authError').textContent = msg;
  $('authError').classList.remove('hidden');
}

async function login() {
  try {
    const data = await api('/api/auth/login', {
      method: 'POST',
      body: { username: $('loginUsername').value, password: $('loginPassword').value }
    });
    token = data.token;
    localStorage.setItem('token', token);
    currentUser = await api('/api/auth/me');
    showApp();
    navigate('feed');
  } catch (err) {
    showAuthError(err.message);
  }
}

async function register() {
  try {
    const data = await api('/api/auth/register', {
      method: 'POST',
      body: {
        username: $('regUsername').value,
        email: $('regEmail').value,
        password: $('regPassword').value,
        display_name: $('regDisplayName').value
      }
    });
    token = data.token;
    localStorage.setItem('token', token);
    currentUser = await api('/api/auth/me');
    showApp();
    navigate('feed');
  } catch (err) {
    showAuthError(err.message);
  }
}

function logout() {
  token = null;
  currentUser = null;
  localStorage.removeItem('token');
  $('navbar').classList.add('hidden');
  hideAllViews();
  $('authView').classList.remove('hidden');
}

function showApp() {
  $('navbar').classList.remove('hidden');
  $('authView').classList.add('hidden');
}

// ── Navigation ──────────────────────────────────────────────────────
function hideAllViews() {
  document.querySelectorAll('.view').forEach(v => v.classList.add('hidden'));
}

function navigate(view, param) {
  hideAllViews();
  closeAllModals();
  switch (view) {
    case 'feed': loadFeed(); break;
    case 'explore': loadExplore(); break;
    case 'profile': loadProfile(param); break;
  }
}

// ── Feed ────────────────────────────────────────────────────────────
async function loadFeed() {
  $('feedView').classList.remove('hidden');
  $('feedAvatar').innerHTML = avatarContent(currentUser);
  $('postImage').addEventListener('change', function () {
    $('postImageName').textContent = this.files[0]?.name || '';
  });
  try {
    const posts = await api('/api/posts');
    $('feedPosts').innerHTML = posts.length
      ? posts.map(postHTML).join('')
      : emptyState('📭', 'Your feed is empty. Follow people to see their posts!');
  } catch (err) {
    $('feedPosts').innerHTML = emptyState('😕', err.message);
  }
}

async function createPost() {
  const content = $('postContent').value.trim();
  if (!content) return;
  const formData = new FormData();
  formData.append('content', content);
  const file = $('postImage').files[0];
  if (file) formData.append('image', file);
  try {
    const post = await api('/api/posts', { method: 'POST', body: formData });
    $('postContent').value = '';
    $('postImage').value = '';
    $('postImageName').textContent = '';
    const container = $('feedPosts');
    const empty = container.querySelector('.empty-state');
    if (empty) container.innerHTML = '';
    container.insertAdjacentHTML('afterbegin', postHTML(post));
  } catch (err) {
    alert(err.message);
  }
}

// ── Explore ─────────────────────────────────────────────────────────
async function loadExplore() {
  $('exploreView').classList.remove('hidden');
  try {
    const posts = await api('/api/posts/explore');
    $('explorePosts').innerHTML = posts.length
      ? posts.map(p => postHTML(p, true)).join('')
      : emptyState('🌍', 'No posts yet. Be the first to post!');
  } catch (err) {
    $('explorePosts').innerHTML = emptyState('😕', err.message);
  }
}

// ── Profile ─────────────────────────────────────────────────────────
async function loadProfile(userId) {
  $('profileView').classList.remove('hidden');
  userId = userId || currentUser.id;
  try {
    const [user, posts] = await Promise.all([
      api(`/api/users/${userId}`),
      api(`/api/posts/user/${userId}`)
    ]);
    const isOwn = currentUser && currentUser.id === user.id;
    let followBtn = '';
    if (!isOwn && currentUser) {
      const { following } = await api(`/api/users/${userId}/is-following`);
      followBtn = following
        ? `<button class="btn btn-ghost btn-sm" onclick="unfollowUser(${userId})">Unfollow</button>`
        : `<button class="btn btn-primary btn-sm" onclick="followUser(${userId})">Follow</button>`;
    }
    $('profileHeader').innerHTML = `
      <div class="avatar-lg">${avatarContent(user)}</div>
      <div class="profile-info">
        <h2>${esc(user.display_name)}</h2>
        <p class="handle">@${esc(user.username)}</p>
        ${user.bio ? `<p class="profile-bio">${esc(user.bio)}</p>` : ''}
        <div class="profile-stats">
          <div class="profile-stat" onclick="showFollowers(${user.id})">
            <span class="stat-count">${user.followers_count}</span>
            <span class="stat-label">Followers</span>
          </div>
          <div class="profile-stat" onclick="showFollowing(${user.id})">
            <span class="stat-count">${user.following_count}</span>
            <span class="stat-label">Following</span>
          </div>
          <div class="profile-stat">
            <span class="stat-count">${user.posts_count}</span>
            <span class="stat-label">Posts</span>
          </div>
        </div>
        ${isOwn ? `<button class="btn btn-ghost btn-sm" onclick="openEditProfile()">Edit Profile</button>` : followBtn}
      </div>
    `;
    $('profilePosts').innerHTML = posts.length
      ? posts.map(p => postHTML(p, true)).join('')
      : emptyState('📝', 'No posts yet.');
  } catch (err) {
    $('profileHeader').innerHTML = `<p>${err.message}</p>`;
  }
}

// ── Follow/Unfollow ─────────────────────────────────────────────────
async function followUser(userId) {
  await api(`/api/users/${userId}/follow`, { method: 'POST' });
  loadProfile(userId);
}

async function unfollowUser(userId) {
  await api(`/api/users/${userId}/follow`, { method: 'DELETE' });
  loadProfile(userId);
}

async function showFollowers(userId) {
  $('followListTitle').textContent = 'Followers';
  const users = await api(`/api/users/${userId}/followers`);
  $('followListContent').innerHTML = users.length
    ? users.map(followItemHTML).join('')
    : '<p style="text-align:center;color:var(--text-muted);padding:20px;">No followers yet</p>';
  $('followListModal').classList.remove('hidden');
}

async function showFollowing(userId) {
  $('followListTitle').textContent = 'Following';
  const users = await api(`/api/users/${userId}/following`);
  $('followListContent').innerHTML = users.length
    ? users.map(followItemHTML).join('')
    : '<p style="text-align:center;color:var(--text-muted);padding:20px;">Not following anyone</p>';
  $('followListModal').classList.remove('hidden');
}

// ── Edit Profile ────────────────────────────────────────────────────
function openEditProfile() {
  $('editDisplayName').value = currentUser.display_name || '';
  $('editBio').value = currentUser.bio || '';
  $('editAvatar').value = '';
  $('editAvatarName').textContent = '';
  $('editAvatar').addEventListener('change', function () {
    $('editAvatarName').textContent = this.files[0]?.name || '';
  });
  $('editProfileModal').classList.remove('hidden');
}

async function saveProfile() {
  const formData = new FormData();
  formData.append('display_name', $('editDisplayName').value);
  formData.append('bio', $('editBio').value);
  const file = $('editAvatar').files[0];
  if (file) formData.append('avatar', file);
  try {
    const updated = await api(`/api/users/${currentUser.id}`, { method: 'PUT', body: formData });
    currentUser = { ...currentUser, ...updated };
    closeModal('editProfileModal');
    loadProfile(currentUser.id);
  } catch (err) {
    alert(err.message);
  }
}

// ── Likes ───────────────────────────────────────────────────────────
async function toggleLike(postId, btn) {
  const isLiked = btn.classList.contains('liked');
  const method = isLiked ? 'DELETE' : 'POST';
  await api(`/api/posts/${postId}/like`, { method });
  btn.classList.toggle('liked');
  const countSpan = btn.querySelector('.like-count');
  let count = parseInt(countSpan.textContent);
  countSpan.textContent = isLiked ? count - 1 : count + 1;
}

// ── Comments ────────────────────────────────────────────────────────
async function openComments(postId) {
  currentPostId = postId;
  $('commentsModal').classList.remove('hidden');
  $('commentContent').value = '';
  try {
    const comments = await api(`/api/posts/${postId}/comments`);
    $('commentsList').innerHTML = comments.length
      ? comments.map(commentHTML).join('')
      : '<p style="text-align:center;color:var(--text-muted);padding:20px;">No comments yet</p>';
  } catch (err) {
    $('commentsList').innerHTML = `<p>${err.message}</p>`;
  }
}

async function addComment() {
  const content = $('commentContent').value.trim();
  if (!content) return;
  try {
    const comment = await api(`/api/posts/${currentPostId}/comments`, {
      method: 'POST',
      body: { content }
    });
    $('commentContent').value = '';
    const list = $('commentsList');
    const empty = list.querySelector('p');
    if (empty) list.innerHTML = '';
    list.insertAdjacentHTML('beforeend', commentHTML(comment));
    list.scrollTop = list.scrollHeight;
    // Update comment count on the post card
    const btn = document.querySelector(`[data-comment-btn="${currentPostId}"] .comment-count`);
    if (btn) btn.textContent = parseInt(btn.textContent) + 1;
  } catch (err) {
    alert(err.message);
  }
}

async function deleteComment(commentId) {
  if (!confirm('Delete this comment?')) return;
  await api(`/api/comments/${commentId}`, { method: 'DELETE' });
  openComments(currentPostId);
}

// ── Delete Post ─────────────────────────────────────────────────────
async function deletePost(postId) {
  if (!confirm('Delete this post?')) return;
  await api(`/api/posts/${postId}`, { method: 'DELETE' });
  document.querySelector(`[data-post-id="${postId}"]`)?.remove();
}

// ── Search ──────────────────────────────────────────────────────────
let searchTimeout;
function handleSearch(query) {
  clearTimeout(searchTimeout);
  if (!query.trim()) {
    $('searchResults').classList.add('hidden');
    return;
  }
  searchTimeout = setTimeout(async () => {
    try {
      const users = await api(`/api/users/search/${encodeURIComponent(query)}`);
      if (users.length) {
        $('searchResults').innerHTML = users.map(u => `
          <div class="search-item" onclick="navigate('profile', ${u.id}); $('searchResults').classList.add('hidden'); $('searchInput').value='';">
            <div class="avatar-sm">${avatarContent(u)}</div>
            <div>
              <div style="font-weight:600">${esc(u.display_name)}</div>
              <div style="color:var(--text-muted);font-size:0.82rem">@${esc(u.username)}</div>
            </div>
          </div>
        `).join('');
        $('searchResults').classList.remove('hidden');
      } else {
        $('searchResults').innerHTML = '<div class="search-item" style="color:var(--text-muted)">No users found</div>';
        $('searchResults').classList.remove('hidden');
      }
    } catch {
      $('searchResults').classList.add('hidden');
    }
  }, 300);
}

// Close search on outside click
document.addEventListener('click', (e) => {
  if (!e.target.closest('.nav-search')) {
    $('searchResults').classList.add('hidden');
  }
});

// ── Modals ──────────────────────────────────────────────────────────
function closeModal(id) { $(id).classList.add('hidden'); }
function closeAllModals() {
  document.querySelectorAll('.modal').forEach(m => m.classList.add('hidden'));
}

// Close modals on background click
document.addEventListener('click', (e) => {
  if (e.target.classList.contains('modal')) {
    e.target.classList.add('hidden');
  }
});

// ── HTML Renderers ──────────────────────────────────────────────────
function esc(str) {
  const div = document.createElement('div');
  div.textContent = str || '';
  return div.innerHTML;
}

function timeAgo(dateStr) {
  const seconds = Math.floor((Date.now() - new Date(dateStr + 'Z').getTime()) / 1000);
  if (seconds < 60) return 'just now';
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 30) return `${days}d ago`;
  return new Date(dateStr).toLocaleDateString();
}

function avatarContent(user) {
  if (user?.avatar_url) {
    return `<img src="${user.avatar_url}" alt="">`;
  }
  return (user?.display_name || user?.username || '?')[0].toUpperCase();
}

function postHTML(post, showLikeWithoutAuth = false) {
  const isOwn = currentUser && currentUser.id === post.user_id;
  const liked = post.liked ? 'liked' : '';
  return `
    <div class="post-card" data-post-id="${post.id}">
      <div class="post-header">
        <div class="avatar-md" onclick="navigate('profile', ${post.user_id})" style="cursor:pointer">${avatarContent(post)}</div>
        <div class="post-header-info">
          <span class="username" onclick="navigate('profile', ${post.user_id})">${esc(post.display_name)}</span>
          <span style="color:var(--text-muted);font-size:0.85rem"> @${esc(post.username)}</span>
          <div class="time">${timeAgo(post.created_at)}</div>
        </div>
      </div>
      <div class="post-content">${esc(post.content)}</div>
      ${post.image_url ? `<img src="${post.image_url}" class="post-image" alt="Post image">` : ''}
      <div class="post-actions">
        <button class="post-action-btn ${liked}" onclick="toggleLike(${post.id}, this)">
          ${liked ? '❤️' : '🤍'} <span class="like-count">${post.likes_count}</span>
        </button>
        <button class="post-action-btn" data-comment-btn="${post.id}" onclick="openComments(${post.id})">
          💬 <span class="comment-count">${post.comments_count}</span>
        </button>
        ${isOwn ? `<button class="post-action-btn post-delete" onclick="deletePost(${post.id})">🗑️</button>` : ''}
      </div>
    </div>
  `;
}

function commentHTML(comment) {
  const isOwn = currentUser && currentUser.id === comment.user_id;
  return `
    <div class="comment-item">
      <div class="avatar-sm">${avatarContent(comment)}</div>
      <div class="comment-body">
        <span class="username" onclick="navigate('profile', ${comment.user_id}); closeModal('commentsModal');">${esc(comment.display_name)}</span>
        <div class="text">${esc(comment.content)}</div>
        <div class="time">${timeAgo(comment.created_at)}</div>
      </div>
      ${isOwn ? `<button class="comment-delete" onclick="deleteComment(${comment.id})">🗑️</button>` : ''}
    </div>
  `;
}

function followItemHTML(user) {
  return `
    <div class="follow-item" onclick="navigate('profile', ${user.id}); closeModal('followListModal');">
      <div class="avatar-sm">${avatarContent(user)}</div>
      <div class="follow-item-info">
        <div class="name">${esc(user.display_name)}</div>
        <div class="handle">@${esc(user.username)}</div>
      </div>
    </div>
  `;
}

function emptyState(emoji, text) {
  return `<div class="empty-state"><div class="emoji">${emoji}</div><p>${text}</p></div>`;
}

// ── Bootstrap ───────────────────────────────────────────────────────
init();
