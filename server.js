const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const db = require('./database');

const app = express();
const PORT = 3000;
const JWT_SECRET = 'social-media-secret-key-change-in-production';

// Ensure uploads directory exists
const uploadsDir = path.join(__dirname, 'public', 'uploads');
if (!fs.existsSync(uploadsDir)) {
  fs.mkdirSync(uploadsDir, { recursive: true });
}

// Multer config for image uploads
const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, uploadsDir),
  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname);
    cb(null, `${Date.now()}-${Math.random().toString(36).slice(2)}${ext}`);
  }
});
const upload = multer({
  storage,
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    const allowed = /jpeg|jpg|png|gif|webp/;
    if (allowed.test(path.extname(file.originalname).toLowerCase())) {
      cb(null, true);
    } else {
      cb(new Error('Only image files are allowed'));
    }
  }
});

app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

// ── Auth Middleware ──────────────────────────────────────────────────
function authenticate(req, res, next) {
  const header = req.headers.authorization;
  if (!header) return res.status(401).json({ error: 'No token provided' });
  try {
    const token = header.split(' ')[1];
    req.user = jwt.verify(token, JWT_SECRET);
    next();
  } catch {
    res.status(401).json({ error: 'Invalid token' });
  }
}

// ── Auth Routes ─────────────────────────────────────────────────────
app.post('/api/auth/register', (req, res) => {
  const { username, email, password, display_name } = req.body;
  if (!username || !email || !password) {
    return res.status(400).json({ error: 'Username, email, and password are required' });
  }
  try {
    const hash = bcrypt.hashSync(password, 10);
    const result = db.prepare(
      'INSERT INTO users (username, email, password, display_name) VALUES (?, ?, ?, ?)'
    ).run(username, email, hash, display_name || username);
    const token = jwt.sign({ id: result.lastInsertRowid, username }, JWT_SECRET, { expiresIn: '7d' });
    res.status(201).json({ token, user: { id: result.lastInsertRowid, username, display_name: display_name || username } });
  } catch (err) {
    if (err.message.includes('UNIQUE')) {
      return res.status(409).json({ error: 'Username or email already exists' });
    }
    res.status(500).json({ error: 'Registration failed' });
  }
});

app.post('/api/auth/login', (req, res) => {
  const { username, password } = req.body;
  const user = db.prepare('SELECT * FROM users WHERE username = ? OR email = ?').get(username, username);
  if (!user || !bcrypt.compareSync(password, user.password)) {
    return res.status(401).json({ error: 'Invalid credentials' });
  }
  const token = jwt.sign({ id: user.id, username: user.username }, JWT_SECRET, { expiresIn: '7d' });
  res.json({ token, user: { id: user.id, username: user.username, display_name: user.display_name } });
});

app.get('/api/auth/me', authenticate, (req, res) => {
  const user = db.prepare('SELECT id, username, email, display_name, bio, avatar_url, created_at FROM users WHERE id = ?').get(req.user.id);
  res.json(user);
});

// ── User Routes ─────────────────────────────────────────────────────
app.get('/api/users/:id', (req, res) => {
  const user = db.prepare(`
    SELECT u.id, u.username, u.display_name, u.bio, u.avatar_url, u.created_at,
      (SELECT COUNT(*) FROM followers WHERE following_id = u.id) AS followers_count,
      (SELECT COUNT(*) FROM followers WHERE follower_id = u.id) AS following_count,
      (SELECT COUNT(*) FROM posts WHERE user_id = u.id) AS posts_count
    FROM users u WHERE u.id = ?
  `).get(req.params.id);
  if (!user) return res.status(404).json({ error: 'User not found' });
  res.json(user);
});

app.put('/api/users/:id', authenticate, upload.single('avatar'), (req, res) => {
  if (req.user.id !== parseInt(req.params.id)) {
    return res.status(403).json({ error: 'Forbidden' });
  }
  const { display_name, bio } = req.body;
  const avatar_url = req.file ? `/uploads/${req.file.filename}` : undefined;
  if (avatar_url) {
    db.prepare('UPDATE users SET display_name = COALESCE(?, display_name), bio = COALESCE(?, bio), avatar_url = ? WHERE id = ?')
      .run(display_name, bio, avatar_url, req.user.id);
  } else {
    db.prepare('UPDATE users SET display_name = COALESCE(?, display_name), bio = COALESCE(?, bio) WHERE id = ?')
      .run(display_name, bio, req.user.id);
  }
  const user = db.prepare('SELECT id, username, display_name, bio, avatar_url FROM users WHERE id = ?').get(req.user.id);
  res.json(user);
});

app.get('/api/users/search/:query', (req, res) => {
  const users = db.prepare(
    "SELECT id, username, display_name, avatar_url FROM users WHERE username LIKE ? OR display_name LIKE ? LIMIT 20"
  ).all(`%${req.params.query}%`, `%${req.params.query}%`);
  res.json(users);
});

// ── Follow Routes ───────────────────────────────────────────────────
app.post('/api/users/:id/follow', authenticate, (req, res) => {
  const followingId = parseInt(req.params.id);
  if (req.user.id === followingId) return res.status(400).json({ error: 'Cannot follow yourself' });
  try {
    db.prepare('INSERT INTO followers (follower_id, following_id) VALUES (?, ?)').run(req.user.id, followingId);
    res.status(201).json({ message: 'Followed' });
  } catch {
    res.status(409).json({ error: 'Already following' });
  }
});

app.delete('/api/users/:id/follow', authenticate, (req, res) => {
  db.prepare('DELETE FROM followers WHERE follower_id = ? AND following_id = ?').run(req.user.id, parseInt(req.params.id));
  res.json({ message: 'Unfollowed' });
});

app.get('/api/users/:id/is-following', authenticate, (req, res) => {
  const row = db.prepare('SELECT 1 FROM followers WHERE follower_id = ? AND following_id = ?').get(req.user.id, parseInt(req.params.id));
  res.json({ following: !!row });
});

app.get('/api/users/:id/followers', (req, res) => {
  const followers = db.prepare(`
    SELECT u.id, u.username, u.display_name, u.avatar_url
    FROM followers f JOIN users u ON f.follower_id = u.id
    WHERE f.following_id = ?
  `).all(req.params.id);
  res.json(followers);
});

app.get('/api/users/:id/following', (req, res) => {
  const following = db.prepare(`
    SELECT u.id, u.username, u.display_name, u.avatar_url
    FROM followers f JOIN users u ON f.following_id = u.id
    WHERE f.follower_id = ?
  `).all(req.params.id);
  res.json(following);
});

// ── Post Routes ─────────────────────────────────────────────────────
app.get('/api/posts', authenticate, (req, res) => {
  const page = parseInt(req.query.page) || 1;
  const limit = 20;
  const offset = (page - 1) * limit;
  const posts = db.prepare(`
    SELECT p.*, u.username, u.display_name, u.avatar_url,
      (SELECT COUNT(*) FROM likes WHERE post_id = p.id) AS likes_count,
      (SELECT COUNT(*) FROM comments WHERE post_id = p.id) AS comments_count,
      (SELECT 1 FROM likes WHERE post_id = p.id AND user_id = ?) AS liked
    FROM posts p
    JOIN users u ON p.user_id = u.id
    WHERE p.user_id = ? OR p.user_id IN (SELECT following_id FROM followers WHERE follower_id = ?)
    ORDER BY p.created_at DESC
    LIMIT ? OFFSET ?
  `).all(req.user.id, req.user.id, req.user.id, limit, offset);
  res.json(posts);
});

app.get('/api/posts/explore', (req, res) => {
  const page = parseInt(req.query.page) || 1;
  const limit = 20;
  const offset = (page - 1) * limit;
  const posts = db.prepare(`
    SELECT p.*, u.username, u.display_name, u.avatar_url,
      (SELECT COUNT(*) FROM likes WHERE post_id = p.id) AS likes_count,
      (SELECT COUNT(*) FROM comments WHERE post_id = p.id) AS comments_count
    FROM posts p
    JOIN users u ON p.user_id = u.id
    ORDER BY p.created_at DESC
    LIMIT ? OFFSET ?
  `).all(limit, offset);
  res.json(posts);
});

app.get('/api/posts/user/:id', (req, res) => {
  const posts = db.prepare(`
    SELECT p.*, u.username, u.display_name, u.avatar_url,
      (SELECT COUNT(*) FROM likes WHERE post_id = p.id) AS likes_count,
      (SELECT COUNT(*) FROM comments WHERE post_id = p.id) AS comments_count
    FROM posts p JOIN users u ON p.user_id = u.id
    WHERE p.user_id = ?
    ORDER BY p.created_at DESC
  `).all(req.params.id);
  res.json(posts);
});

app.post('/api/posts', authenticate, upload.single('image'), (req, res) => {
  const { content } = req.body;
  if (!content || !content.trim()) return res.status(400).json({ error: 'Content is required' });
  const image_url = req.file ? `/uploads/${req.file.filename}` : '';
  const result = db.prepare('INSERT INTO posts (user_id, content, image_url) VALUES (?, ?, ?)').run(req.user.id, content, image_url);
  const post = db.prepare(`
    SELECT p.*, u.username, u.display_name, u.avatar_url
    FROM posts p JOIN users u ON p.user_id = u.id WHERE p.id = ?
  `).get(result.lastInsertRowid);
  res.status(201).json({ ...post, likes_count: 0, comments_count: 0, liked: null });
});

app.delete('/api/posts/:id', authenticate, (req, res) => {
  const post = db.prepare('SELECT * FROM posts WHERE id = ?').get(req.params.id);
  if (!post) return res.status(404).json({ error: 'Post not found' });
  if (post.user_id !== req.user.id) return res.status(403).json({ error: 'Forbidden' });
  db.prepare('DELETE FROM posts WHERE id = ?').run(req.params.id);
  res.json({ message: 'Post deleted' });
});

// ── Like Routes ─────────────────────────────────────────────────────
app.post('/api/posts/:id/like', authenticate, (req, res) => {
  try {
    db.prepare('INSERT INTO likes (post_id, user_id) VALUES (?, ?)').run(parseInt(req.params.id), req.user.id);
    res.status(201).json({ message: 'Liked' });
  } catch {
    res.status(409).json({ error: 'Already liked' });
  }
});

app.delete('/api/posts/:id/like', authenticate, (req, res) => {
  db.prepare('DELETE FROM likes WHERE post_id = ? AND user_id = ?').run(parseInt(req.params.id), req.user.id);
  res.json({ message: 'Unliked' });
});

// ── Comment Routes ──────────────────────────────────────────────────
app.get('/api/posts/:id/comments', (req, res) => {
  const comments = db.prepare(`
    SELECT c.*, u.username, u.display_name, u.avatar_url
    FROM comments c JOIN users u ON c.user_id = u.id
    WHERE c.post_id = ?
    ORDER BY c.created_at ASC
  `).all(req.params.id);
  res.json(comments);
});

app.post('/api/posts/:id/comments', authenticate, (req, res) => {
  const { content } = req.body;
  if (!content || !content.trim()) return res.status(400).json({ error: 'Content is required' });
  const result = db.prepare('INSERT INTO comments (post_id, user_id, content) VALUES (?, ?, ?)').run(parseInt(req.params.id), req.user.id, content);
  const comment = db.prepare(`
    SELECT c.*, u.username, u.display_name, u.avatar_url
    FROM comments c JOIN users u ON c.user_id = u.id WHERE c.id = ?
  `).get(result.lastInsertRowid);
  res.status(201).json(comment);
});

app.delete('/api/comments/:id', authenticate, (req, res) => {
  const comment = db.prepare('SELECT * FROM comments WHERE id = ?').get(req.params.id);
  if (!comment) return res.status(404).json({ error: 'Comment not found' });
  if (comment.user_id !== req.user.id) return res.status(403).json({ error: 'Forbidden' });
  db.prepare('DELETE FROM comments WHERE id = ?').run(req.params.id);
  res.json({ message: 'Comment deleted' });
});

// ── SPA Fallback ────────────────────────────────────────────────────
app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

app.listen(PORT, () => {
  console.log(`Social Media app running at http://localhost:${PORT}`);
});
