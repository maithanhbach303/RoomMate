import 'dotenv/config';
import crypto from 'node:crypto';
import http from 'node:http';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import morgan from 'morgan';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import db from './db.js';
import { auth, optionalAuth } from './middleware.js';
import { createEmailMailer, getEmailOtpStatus } from './auth/emailMailer.js';
import { OTP_TTL_MINUTES, RESEND_COOLDOWN_SECONDS, createEmailOtpService } from './auth/emailOtpService.js';
import { attachSocketServer } from './chat/socketServer.js';
import { createAppointmentService, formatVNTime } from './appointments/appointmentService.js';
import { createReviewService } from './reviews/reviewService.js';
import { createRoommateService } from './roommate/roommateService.js';
import {
  createAndEmitNotification,
  deleteNotification,
  getUnreadNotificationCount,
  listNotifications,
  markAllNotificationsRead,
  markNotificationRead
} from './notifications/notificationService.js';
import {
  getConversationMessages,
  getOrCreateConversation,
  listConversations,
  markMessagesDelivered,
  markMessagesRead,
  persistMessage
} from './chat/chatService.js';
import {
  deleteFromCloudinary,
  isCloudinaryConfigured,
  isOwnedCloudinaryPublicId,
  uploadBufferToCloudinary
} from './cloudinary.js';
import { parseMultipart } from './multipart.js';
import {
  LISTING_STATUSES,
  MAX_IMAGES_PER_LISTING,
  canTransitionStatus,
  formatListingsResponse,
  isValidUuid,
  normalizeImageUrls,
  sanitizePostgrestSearch,
  validateImageFile,
  validateListingPayload
} from './listingHelpers.js';

const app = express();
const server = http.createServer(app);
const PORT = process.env.PORT || 4000;
const SECRET = process.env.JWT_SECRET;
const AUTO_APPROVE_LISTINGS = process.env.AUTO_APPROVE_LISTINGS !== 'false';
const CLIENT_ORIGINS = (process.env.CLIENT_ORIGIN || 'http://localhost:5173')
  .split(',')
  .map(s => s.trim())
  .filter(Boolean);

if (!SECRET || SECRET.length < 32) {
  throw new Error('JWT_SECRET must contain at least 32 characters.');
}

app.use(helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' } }));
app.use(
  cors({
    origin: CLIENT_ORIGINS,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization']
  })
);
app.use(express.json({ limit: '1mb' }));
app.use(morgan('dev'));

// Initialize Socket.IO on the same HTTP server using existing JWT secret
const socketCtx = attachSocketServer(server, {
  db,
  jwtSecret: SECRET,
  clientOrigins: CLIENT_ORIGINS
});

const emailMailer = createEmailMailer();
const otpService = createEmailOtpService({
  db,
  mailer: emailMailer,
  jwtSecret: SECRET
});
const appointmentService = createAppointmentService();
const reviewService = createReviewService();
const roommateService = createRoommateService();

const fail = (res, error, status = 500, extra = {}) =>
  res.status(status).json({ error, ...extra });
const publicUser = u => ({
  id: u.id,
  name: u.name,
  email: u.email,
  email_verified: Boolean(u.email_verified),
  email_verified_at: u.email_verified_at || null
});
const tokenFor = u => jwt.sign({ id: u.id, email: u.email }, SECRET, { expiresIn: '7d' });
const getUser = async id => db.from('users').select('*').eq('id', id).maybeSingle();
const isOwnerOf = (listing, userId) =>
  Boolean(userId && (listing.landlord_id === userId || listing.user_id === userId));
const getClientIp = req =>
  String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() || req.ip || 'unknown';

async function requireVerifiedEmail(userId, actionLabel = 'thực hiện thao tác này') {
  const { data: u, error } = await db
    .from('users')
    .select('id,email_verified')
    .eq('id', userId)
    .maybeSingle();
  if (error || !u) return { ok: false, status: 401, error: 'Không thể xác thực tài khoản.' };
  if (!u.email_verified) {
    return {
      ok: false,
      status: 403,
      code: 'EMAIL_VERIFICATION_REQUIRED',
      error: `Vui lòng xác minh địa chỉ email bằng mã OTP trước khi ${actionLabel}.`
    };
  }
  return { ok: true };
}

const LISTING_SELECT = '*,users!listings_landlord_id_fkey(id,name,created_at,email_verified)';

// Health check
app.get('/api/health', async (_req, res) => {
  try {
    const { error } = await db.from('users').select('id').limit(1);
    return res.status(error ? 503 : 200).json({
      ok: !error,
      database: 'supabase',
      cloudinary: isCloudinaryConfigured(),
      error: error?.message || null
    });
  } catch (err) {
    return res.status(503).json({
      ok: false,
      database: 'supabase',
      cloudinary: isCloudinaryConfigured(),
      error: err?.message || 'Database health check failed'
    });
  }
});

// ==================== AUTH & EMAIL OTP ====================
app.get('/api/auth/otp-status', (_req, res) => {
  return res.json({
    ...getEmailOtpStatus(),
    expires_in_seconds: OTP_TTL_MINUTES * 60,
    resend_cooldown_seconds: RESEND_COOLDOWN_SECONDS
  });
});

app.post('/api/auth/send-otp', optionalAuth, async (req, res) => {
  const { email, purpose = 'register' } = req.body || {};
  try {
    const result = await otpService.sendOtp({
      rawEmail: email,
      purpose,
      userId: req.user?.id || null,
      ip: getClientIp(req)
    });
    return res.status(200).json(result);
  } catch (err) {
    return fail(res, err.message || 'Không thể gửi mã OTP email.', err.status || 500, {
      ...(err.retry_after !== undefined ? { retry_after: err.retry_after } : {})
    });
  }
});

app.post('/api/auth/resend-otp', optionalAuth, async (req, res) => {
  const { session_id, email, purpose = 'register' } = req.body || {};
  try {
    const result = await otpService.resendOtp({
      sessionId: session_id,
      rawEmail: email,
      purpose,
      userId: req.user?.id || null,
      ip: getClientIp(req)
    });
    return res.status(200).json(result);
  } catch (err) {
    return fail(res, err.message || 'Không thể gửi lại mã OTP email.', err.status || 500, {
      ...(err.retry_after !== undefined ? { retry_after: err.retry_after } : {})
    });
  }
});

app.post('/api/auth/verify-otp', optionalAuth, async (req, res) => {
  const { session_id, code } = req.body || {};
  try {
    const result = await otpService.verifyOtp({
      sessionId: session_id,
      code,
      userId: req.user?.id || null
    });
    return res.status(200).json(result);
  } catch (err) {
    return fail(res, err.message || 'Không thể xác minh mã OTP.', err.status || 500, {
      ...(err.remaining_attempts !== undefined
        ? { remaining_attempts: err.remaining_attempts }
        : {}),
      ...(err.locked ? { locked: true } : {})
    });
  }
});

app.post('/api/auth/register', async (req, res) => {
  const { name, email, password, confirm_password, email_verification_token } = req.body || {};
  if (!name?.trim() || !email?.trim() || !password || password.length < 8) {
    return fail(res, 'Nhập tên, email và mật khẩu ít nhất 8 ký tự.', 400);
  }
  if (confirm_password !== undefined && password !== confirm_password) {
    return fail(res, 'Mật khẩu xác nhận chưa khớp.', 400);
  }

  const normalized = email.trim().toLowerCase();
  const { data: existing, error: lookupError } = await db
    .from('users')
    .select('id')
    .eq('email', normalized)
    .maybeSingle();
  if (lookupError) return fail(res, 'Không thể kiểm tra tài khoản.');
  if (existing) return fail(res, 'Email này đã được sử dụng.', 409);

  // Verify signed email OTP proof issued by backend /api/auth/verify-otp
  let verifiedEmail;
  try {
    verifiedEmail = await otpService.consumeRegistrationProof(email_verification_token, normalized);
  } catch (err) {
    return fail(res, err.message || 'Email chưa được xác minh bằng mã OTP.', err.status || 400);
  }

  const { data: user, error } = await db
    .from('users')
    .insert({
      name: name.trim(),
      email: verifiedEmail.email,
      password_hash: await bcrypt.hash(password, 12),
      email_verified: true,
      email_verified_at: verifiedEmail.verifiedAt
    })
    .select()
    .single();
  if (error) {
    if (error.code === '23505') {
      return fail(res, 'Email này đã được sử dụng.', 409);
    }
    return fail(res, 'Không thể tạo tài khoản.');
  }

  const { error: profileError } = await db.from('profiles').insert({ user_id: user.id });
  if (profileError) {
    await db.from('users').delete().eq('id', user.id);
    return fail(res, 'Không thể tạo hồ sơ tài khoản.');
  }
  return res.status(201).json({ token: tokenFor(user), user: publicUser(user) });
});

app.post('/api/auth/login', async (req, res) => {
  const { email, password } = req.body || {};
  const { data: user, error } = await db
    .from('users')
    .select('*')
    .eq('email', (email || '').trim().toLowerCase())
    .maybeSingle();
  if (error) return fail(res, 'Không thể đăng nhập.');
  if (!user || !(await bcrypt.compare(password || '', user.password_hash))) {
    return fail(res, 'Email hoặc mật khẩu chưa chính xác.', 401);
  }
  return res.json({ token: tokenFor(user), user: publicUser(user) });
});

app.get('/api/auth/me', auth, async (req, res) => {
  const { data: user, error } = await getUser(req.user.id);
  if (error) return fail(res, 'Không thể tải tài khoản.');
  if (!user) return fail(res, 'Không tìm thấy tài khoản.', 404);
  return res.json({ user: publicUser(user) });
});

// ==================== PUBLIC LISTINGS ====================
app.get('/api/listings', async (req, res) => {
  const {
    q = '',
    city = '',
    province = '',
    district = '',
    property_type = '',
    furnished = '',
    gender = '',
    minPrice = '',
    maxPrice = '',
    minArea = '',
    maxArea = '',
    sort = 'newest',
    page = '1',
    limit: rawLimit = '12'
  } = req.query;

  // Strictly public: only ACTIVE listings are returned.
  let query = db
    .from('listings')
    .select(LISTING_SELECT, { count: 'exact' })
    .eq('status', 'ACTIVE');

  const safeQ = sanitizePostgrestSearch(q);
  if (safeQ) {
    query = query.or(
      `title.ilike.%${safeQ}%,description.ilike.%${safeQ}%,district.ilike.%${safeQ}%,province.ilike.%${safeQ}%,ward.ilike.%${safeQ}%,address.ilike.%${safeQ}%`
    );
  }

  const areaCity = sanitizePostgrestSearch(province || city);
  if (areaCity) {
    query = query.or(`province.ilike.%${areaCity}%,city.ilike.%${areaCity}%`);
  }

  const safeDistrict = sanitizePostgrestSearch(district);
  if (safeDistrict && safeDistrict !== 'Tất cả khu vực') {
    query = query.ilike('district', `%${safeDistrict}%`);
  }

  if (property_type && property_type !== 'Tất cả') {
    query = query.eq('property_type', String(property_type).trim());
  }

  if (furnished && furnished !== 'Tất cả') {
    query = query.eq('furnished', String(furnished).trim());
  }

  if (gender && gender !== 'Tất cả') {
    const safeGender = sanitizePostgrestSearch(gender);
    if (safeGender) {
      query = query.or(`gender_preference.eq.${safeGender},gender_preference.eq.Không yêu cầu`);
    }
  }

  if (minPrice !== '' && Number.isFinite(Number(minPrice))) {
    query = query.gte('price', Math.max(0, Number(minPrice)));
  }
  if (maxPrice !== '' && Number.isFinite(Number(maxPrice))) {
    query = query.lte('price', Math.max(0, Number(maxPrice)));
  }
  if (minArea !== '' && Number.isFinite(Number(minArea))) {
    query = query.gte('area', Math.max(0, Number(minArea)));
  }
  if (maxArea !== '' && Number.isFinite(Number(maxArea))) {
    query = query.lte('area', Math.max(0, Number(maxArea)));
  }

  const sortMap = {
    newest: ['created_at', { ascending: false }],
    price_asc: ['price', { ascending: true }],
    price_desc: ['price', { ascending: false }],
    views: ['views_count', { ascending: false }]
  };
  const [sortCol, sortOpts] = sortMap[sort] || sortMap.newest;

  const p = Math.max(1, parseInt(page, 10) || 1);
  const limit = Math.min(50, Math.max(1, parseInt(rawLimit, 10) || 12));

  const { data, error, count } = await query
    .order(sortCol, sortOpts)
    .range((p - 1) * limit, p * limit - 1);

  if (error) {
    console.error('GET /api/listings error:', error);
    return fail(res, 'Không thể tải danh sách tin đăng.');
  }

  const items = formatListingsResponse(data || [], {
    viewerId: null,
    includeContactPhone: true
  });

  return res.json({
    items,
    total: count || 0,
    page: p,
    limit,
    pages: Math.max(1, Math.ceil((count || 0) / limit))
  });
});

// ==================== LANDLORD LISTINGS ====================
app.get('/api/landlord/listings', auth, async (req, res) => {
  const {
    status = 'ALL',
    q = '',
    sort = 'newest',
    page = '1',
    limit: rawLimit = '10'
  } = req.query;

  let query = db
    .from('listings')
    .select(LISTING_SELECT, { count: 'exact' })
    .eq('landlord_id', req.user.id);

  if (status && status !== 'ALL') {
    if (!LISTING_STATUSES.includes(status)) {
      return fail(res, 'Trạng thái lọc không hợp lệ.', 400);
    }
    query = query.eq('status', status);
  }

  const safeQ = sanitizePostgrestSearch(q);
  if (safeQ) {
    query = query.or(
      `title.ilike.%${safeQ}%,district.ilike.%${safeQ}%,province.ilike.%${safeQ}%,ward.ilike.%${safeQ}%,address.ilike.%${safeQ}%`
    );
  }

  const sortMap = {
    newest: ['updated_at', { ascending: false }],
    created: ['created_at', { ascending: false }],
    price_asc: ['price', { ascending: true }],
    price_desc: ['price', { ascending: false }],
    views: ['views_count', { ascending: false }]
  };
  const [sortCol, sortOpts] = sortMap[sort] || sortMap.newest;

  const p = Math.max(1, parseInt(page, 10) || 1);
  const limit = Math.min(50, Math.max(1, parseInt(rawLimit, 10) || 10));

  const [{ data, error, count }, { data: statusRows, error: statsError }] = await Promise.all([
    query.order(sortCol, sortOpts).range((p - 1) * limit, p * limit - 1),
    db.from('listings').select('status,views_count').eq('landlord_id', req.user.id)
  ]);

  if (error || statsError) {
    console.error('GET /api/landlord/listings error:', error || statsError);
    return fail(res, 'Không thể tải danh sách tin đăng của bạn.');
  }

  const counts = {
    ALL: 0,
    DRAFT: 0,
    PENDING: 0,
    ACTIVE: 0,
    REJECTED: 0,
    HIDDEN: 0,
    RENTED: 0
  };
  let totalViews = 0;
  for (const row of statusRows || []) {
    counts.ALL += 1;
    if (counts[row.status] !== undefined) counts[row.status] += 1;
    totalViews += Number(row.views_count || 0);
  }

  const items = formatListingsResponse(data || [], {
    viewerId: req.user.id,
    includeContactPhone: true
  });

  return res.json({
    items,
    total: count || 0,
    page: p,
    limit,
    pages: Math.max(1, Math.ceil((count || 0) / limit)),
    counts,
    total_views: totalViews
  });
});

// ==================== LISTING DETAIL ====================
app.get('/api/listings/:id', optionalAuth, async (req, res) => {
  const { id } = req.params;
  if (!isValidUuid(id)) {
    return fail(res, 'Mã tin đăng không hợp lệ.', 400);
  }

  const { data, error } = await db
    .from('listings')
    .select(LISTING_SELECT)
    .eq('id', id)
    .maybeSingle();

  if (error) {
    console.error('GET /api/listings/:id error:', error);
    return fail(res, 'Không thể tải tin đăng.');
  }
  if (!data) {
    return fail(res, 'Tin đăng không tồn tại.', 404);
  }

  const owner = isOwnerOf(data, req.user?.id);

  // Only ACTIVE listings are publicly visible; owners can preview all their own statuses.
  if (data.status !== 'ACTIVE' && !owner) {
    return fail(res, 'Tin đăng không khả dụng hoặc đã được ẩn.', 404);
  }

  let updatedViews = Number(data.views_count || 0);
  if (data.status === 'ACTIVE' && !owner && req.query.track !== '0') {
    const { data: rpcViews, error: rpcErr } = await db.rpc('increment_listing_views', {
      target_listing_id: id
    });
    if (!rpcErr && typeof rpcViews === 'number') {
      updatedViews = rpcViews;
    } else if (rpcErr) {
      const nextViews = updatedViews + 1;
      const { error: incErr } = await db
        .from('listings')
        .update({ views_count: nextViews })
        .eq('id', id);
      if (!incErr) updatedViews = nextViews;
    }
  }

  const [formatted] = formatListingsResponse([{ ...data, views_count: updatedViews }], {
    viewerId: req.user?.id || null,
    includeContactPhone: true
  });

  return res.json({ item: formatted, is_owner: owner });
});

// ==================== CREATE LISTING ====================
app.post('/api/listings', auth, async (req, res) => {
  const rawBody = req.body || {};
  const requestedStatus = String(rawBody.status || '').toUpperCase().trim();

  // Never trust client landlord_id/user_id; always derive from JWT.
  let targetStatus;
  if (requestedStatus === 'DRAFT') {
    targetStatus = 'DRAFT';
  } else if (requestedStatus === 'PENDING') {
    targetStatus = 'PENDING';
  } else {
    targetStatus = AUTO_APPROVE_LISTINGS ? 'ACTIVE' : 'PENDING';
  }

  // Drafts allowed without email verification; publishing requires verified email.
  if (targetStatus !== 'DRAFT') {
    const gate = await requireVerifiedEmail(req.user.id, 'đăng tin cho thuê phòng');
    if (!gate.ok) return fail(res, gate.error, gate.status, { code: gate.code });
  }

  const validation = validateListingPayload(rawBody, {
    isDraft: targetStatus === 'DRAFT',
    ownerUserId: req.user.id
  });
  if (!validation.ok) {
    return fail(res, validation.error, 400, { errors: validation.errors });
  }

  const payload = {
    ...validation.data,
    images: validation.data.images || [],
    landlord_id: req.user.id,
    user_id: req.user.id,
    status: targetStatus,
    views_count: 0
  };

  const { data, error } = await db
    .from('listings')
    .insert(payload)
    .select(LISTING_SELECT)
    .single();

  if (error) {
    console.error('POST /api/listings error:', error);
    return fail(res, 'Không thể tạo tin đăng. Vui lòng kiểm tra lại dữ liệu.');
  }

  const [formatted] = formatListingsResponse([data], {
    viewerId: req.user.id,
    includeContactPhone: true
  });

  return res.status(201).json({ item: formatted });
});

// ==================== UPDATE LISTING (PUT & PATCH) ====================
async function handleUpdateListing(req, res) {
  const { id } = req.params;
  if (!isValidUuid(id)) {
    return fail(res, 'Mã tin đăng không hợp lệ.', 400);
  }

  const { data: existing, error: fetchError } = await db
    .from('listings')
    .select('*')
    .eq('id', id)
    .maybeSingle();

  if (fetchError) return fail(res, 'Không thể tải tin đăng.');
  if (!existing) return fail(res, 'Không tìm thấy tin đăng.', 404);
  if (!isOwnerOf(existing, req.user.id)) {
    return fail(res, 'Bạn không có quyền chỉnh sửa tin đăng này.', 403);
  }

  const rawBody = req.body || {};
  let nextStatus = existing.status;

  if (rawBody.status !== undefined) {
    const requested = String(rawBody.status).toUpperCase().trim();
    const effective =
      requested === 'ACTIVE' && !AUTO_APPROVE_LISTINGS && existing.status !== 'ACTIVE'
        ? 'PENDING'
        : requested;
    const transition = canTransitionStatus(existing.status, effective);
    if (!transition.ok) return fail(res, transition.error, 400);
    if (
      (effective === 'ACTIVE' || effective === 'PENDING') &&
      existing.status !== 'ACTIVE' &&
      existing.status !== 'PENDING'
    ) {
      const gate = await requireVerifiedEmail(req.user.id, 'hiển thị tin đăng công khai');
      if (!gate.ok) return fail(res, gate.error, gate.status, { code: gate.code });
    }
    nextStatus = effective;
  }

  const mergedInput = {
    ...existing,
    ...rawBody,
    province: rawBody.province ?? rawBody.city ?? existing.province ?? existing.city,
    property_type: rawBody.property_type ?? rawBody.room_type ?? existing.property_type ?? existing.room_type
  };

  const validation = validateListingPayload(mergedInput, {
    isDraft: nextStatus === 'DRAFT' || nextStatus === 'HIDDEN',
    ownerUserId: req.user.id
  });
  if (!validation.ok) {
    return fail(res, validation.error, 400, { errors: validation.errors });
  }

  // Track any owned Cloudinary images removed during update for best-effort cleanup
  const removedPublicIds = [];
  if (validation.data.images !== undefined && Array.isArray(existing.images)) {
    const keptIds = new Set(
      validation.data.images.map(img => img.public_id).filter(Boolean)
    );
    for (const oldImg of existing.images) {
      if (
        oldImg?.public_id &&
        isOwnedCloudinaryPublicId(oldImg.public_id, req.user.id) &&
        !keptIds.has(oldImg.public_id)
      ) {
        removedPublicIds.push(oldImg.public_id);
      }
    }
  }

  const updates = {
    ...validation.data,
    status: nextStatus
  };

  const { data: updated, error: updateError } = await db
    .from('listings')
    .update(updates)
    .eq('id', existing.id)
    .select(LISTING_SELECT)
    .single();

  if (updateError) {
    console.error('UPDATE /api/listings/:id error:', updateError);
    return fail(res, 'Không thể cập nhật tin đăng.');
  }

  if (removedPublicIds.length > 0) {
    Promise.allSettled(removedPublicIds.map(pid => deleteFromCloudinary(pid))).catch(() => {});
  }

  const [formatted] = formatListingsResponse([updated], {
    viewerId: req.user.id,
    includeContactPhone: true
  });

  return res.json({ item: formatted });
}

app.put('/api/listings/:id', auth, handleUpdateListing);
app.patch('/api/listings/:id', auth, handleUpdateListing);

// ==================== UPDATE STATUS ====================
app.patch('/api/listings/:id/status', auth, async (req, res) => {
  const { id } = req.params;
  if (!isValidUuid(id)) {
    return fail(res, 'Mã tin đăng không hợp lệ.', 400);
  }

  const nextStatus = String(req.body?.status || '').toUpperCase().trim();
  if (!LISTING_STATUSES.includes(nextStatus)) {
    return fail(res, 'Trạng thái tin đăng không hợp lệ.', 400);
  }

  const { data: existing, error: fetchError } = await db
    .from('listings')
    .select('*')
    .eq('id', id)
    .maybeSingle();

  if (fetchError) return fail(res, 'Không thể tải tin đăng.');
  if (!existing) return fail(res, 'Không tìm thấy tin đăng.', 404);
  if (!isOwnerOf(existing, req.user.id)) {
    return fail(res, 'Bạn không có quyền thay đổi trạng thái tin đăng này.', 403);
  }

  const transition = canTransitionStatus(existing.status, nextStatus);
  if (!transition.ok) {
    return fail(res, transition.error, 400);
  }

  if (nextStatus === 'ACTIVE' || nextStatus === 'PENDING') {
    const gate = await requireVerifiedEmail(req.user.id, 'hiển thị tin đăng công khai');
    if (!gate.ok) return fail(res, gate.error, gate.status, { code: gate.code });

    const check = validateListingPayload(existing, { isDraft: false });
    if (!check.ok) {
      return fail(
        res,
        `Tin đăng chưa đủ thông tin để ${nextStatus === 'ACTIVE' ? 'hiển thị' : 'gửi duyệt'}: ${check.error}`,
        400,
        { errors: check.errors }
      );
    }
  }

  const { data: updated, error: updateError } = await db
    .from('listings')
    .update({ status: nextStatus })
    .eq('id', existing.id)
    .select(LISTING_SELECT)
    .single();

  if (updateError) {
    console.error('PATCH /api/listings/:id/status error:', updateError);
    return fail(res, 'Không thể cập nhật trạng thái tin đăng.');
  }

  const [formatted] = formatListingsResponse([updated], {
    viewerId: req.user.id,
    includeContactPhone: true
  });

  if (nextStatus === 'ACTIVE' && existing.status !== 'ACTIVE') {
    createAndEmitNotification(db, socketCtx.io, {
      userId: req.user.id,
      type: 'listing_approved',
      title: 'Tin đăng đã được hiển thị',
      content: `Tin đăng "${updated.title}" hiện đã xuất hiện công khai trên RoomMate.`,
      referenceId: updated.id,
      referenceType: 'listing',
      data: { listing_id: updated.id, status: nextStatus },
      dedupeKey: `listing:${updated.id}:${nextStatus}:${updated.updated_at}`
    }).catch(() => {});
  } else if (nextStatus === 'REJECTED' && existing.status !== 'REJECTED') {
    createAndEmitNotification(db, socketCtx.io, {
      userId: updated.landlord_id || updated.user_id,
      type: 'listing_rejected',
      title: 'Tin đăng bị từ chối',
      content: `Tin đăng "${updated.title}" cần chỉnh sửa lại trước khi hiển thị công khai.`,
      referenceId: updated.id,
      referenceType: 'listing',
      data: { listing_id: updated.id, status: nextStatus },
      dedupeKey: `listing:${updated.id}:${nextStatus}:${updated.updated_at}`
    }).catch(() => {});
  }

  return res.json({ item: formatted });
});

// ==================== DELETE LISTING ====================
app.delete('/api/listings/:id', auth, async (req, res) => {
  const { id } = req.params;
  if (!isValidUuid(id)) {
    return fail(res, 'Mã tin đăng không hợp lệ.', 400);
  }

  const { data: item, error } = await db
    .from('listings')
    .select('id,landlord_id,user_id,images')
    .eq('id', id)
    .maybeSingle();

  if (error) return fail(res, 'Không thể tải tin đăng.');
  if (!item) return fail(res, 'Không tìm thấy tin đăng.', 404);
  if (!isOwnerOf(item, req.user.id)) {
    return fail(res, 'Bạn không có quyền xóa tin đăng này.', 403);
  }

  const { error: deleteError } = await db.from('listings').delete().eq('id', item.id);
  if (deleteError) {
    console.error('DELETE /api/listings/:id error:', deleteError);
    return fail(res, 'Không thể xóa tin đăng.');
  }

  // Best-effort cleanup of Cloudinary assets belonging to this user
  const publicIds = (Array.isArray(item.images) ? item.images : [])
    .map(img => img?.public_id)
    .filter(pid => isOwnedCloudinaryPublicId(pid, req.user.id));
  if (publicIds.length > 0) {
    Promise.allSettled(publicIds.map(pid => deleteFromCloudinary(pid))).catch(() => {});
  }

  return res.json({ ok: true });
});

// Helper: validate & upload multipart files to Cloudinary
async function handleCloudinaryFilesUpload(req, { subfolder, maxAllowed = MAX_IMAGES_PER_LISTING }) {
  if (!isCloudinaryConfigured()) {
    throw Object.assign(
      new Error(
        'Chưa cấu hình Cloudinary trên server. Hãy thêm CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, CLOUDINARY_API_SECRET vào server/.env.'
      ),
      { status: 503 }
    );
  }

  const parsed = await parseMultipart(req, { maxFiles: MAX_IMAGES_PER_LISTING });
  const uploadedFiles = parsed.files.filter(f => f.size > 0);
  if (uploadedFiles.length === 0) {
    throw Object.assign(new Error('Vui lòng chọn ít nhất một tệp hình ảnh hợp lệ.'), { status: 400 });
  }
  if (uploadedFiles.length > maxAllowed) {
    throw Object.assign(
      new Error(`Chỉ có thể tải thêm tối đa ${maxAllowed} ảnh (giới hạn ${MAX_IMAGES_PER_LISTING} ảnh/tin).`),
      { status: 400 }
    );
  }

  const validated = [];
  for (const file of uploadedFiles) {
    const check = validateImageFile(file);
    if (!check.ok) {
      throw Object.assign(new Error(`${file.originalName || 'Ảnh'}: ${check.error}`), { status: 400 });
    }
    validated.push({ ...file, ...check });
  }

  const results = [];
  const createdPublicIds = [];
  for (let i = 0; i < validated.length; i += 1) {
    const file = validated[i];
    try {
      const uploaded = await uploadBufferToCloudinary(file.buffer, {
        mimeType: file.mimeType,
        filename: file.originalName || `room-${i + 1}.${file.extension}`,
        subfolder
      });
      if (uploaded.public_id) createdPublicIds.push(uploaded.public_id);
      results.push({
        id: crypto.randomUUID(),
        url: uploaded.url,
        public_id: uploaded.public_id,
        is_cover: false,
        name: (file.originalName || `room-${i + 1}.${file.extension}`).slice(0, 120)
      });
    } catch (err) {
      // Rollback any images already uploaded in this failed batch
      if (createdPublicIds.length > 0) {
        Promise.allSettled(createdPublicIds.map(pid => deleteFromCloudinary(pid))).catch(() => {});
      }
      throw err;
    }
  }

  return { fields: parsed.fields, images: results };
}

// ==================== DIRECT CLOUDINARY UPLOAD (STEP 4) ====================
app.post('/api/uploads/images', auth, async (req, res) => {
  try {
    const { images } = await handleCloudinaryFilesUpload(req, {
      subfolder: req.user.id,
      maxAllowed: MAX_IMAGES_PER_LISTING
    });
    return res.status(201).json({ images });
  } catch (err) {
    console.error('POST /api/uploads/images error:', err);
    return fail(res, err.message || 'Không thể tải ảnh lên Cloudinary.', err.status || 500);
  }
});

// ==================== LISTING IMAGES (CLOUDINARY OR URL) ====================
app.post('/api/listings/:id/images', auth, async (req, res) => {
  const { id } = req.params;
  if (!isValidUuid(id)) {
    return fail(res, 'Mã tin đăng không hợp lệ.', 400);
  }

  const { data: listing, error: fetchError } = await db
    .from('listings')
    .select('*')
    .eq('id', id)
    .maybeSingle();

  if (fetchError) return fail(res, 'Không thể tải tin đăng.');
  if (!listing) return fail(res, 'Không tìm thấy tin đăng.', 404);
  if (!isOwnerOf(listing, req.user.id)) {
    return fail(res, 'Bạn không có quyền cập nhật ảnh tin đăng này.', 403);
  }

  const existingImages = Array.isArray(listing.images) ? listing.images : [];
  const contentType = String(req.headers['content-type'] || '').toLowerCase();
  let merged = [];

  if (contentType.includes('multipart/form-data')) {
    const remaining = MAX_IMAGES_PER_LISTING - existingImages.length;
    if (remaining <= 0) {
      return fail(res, `Mỗi tin đăng chỉ được tối đa ${MAX_IMAGES_PER_LISTING} ảnh.`, 400);
    }
    try {
      const { fields, images: uploadedImages } = await handleCloudinaryFilesUpload(req, {
        subfolder: `${req.user.id}/${listing.id}`,
        maxAllowed: remaining
      });
      const coverIndex =
        fields.coverIndex !== undefined && fields.coverIndex !== '' && Number.isInteger(Number(fields.coverIndex))
          ? Number(fields.coverIndex)
          : -1;
      if (coverIndex >= 0 && coverIndex < uploadedImages.length) {
        uploadedImages[coverIndex].is_cover = true;
        merged = [
          ...existingImages.map(img => ({ ...img, is_cover: false })),
          ...uploadedImages
        ];
      } else {
        merged = [...existingImages, ...uploadedImages];
      }
    } catch (err) {
      return fail(res, err.message || 'Không thể tải ảnh lên Cloudinary.', err.status || 400);
    }
  } else {
    const body = req.body || {};
    let incoming = [];
    if (Array.isArray(body.images)) {
      incoming = body.images;
    } else if (Array.isArray(body.urls)) {
      incoming = body.urls.map(url => ({ url }));
    } else if (typeof body.url === 'string' && body.url.trim()) {
      incoming = [{ url: body.url, is_cover: Boolean(body.is_cover), name: body.name || '' }];
    } else {
      return fail(res, 'Vui lòng tải file ảnh hoặc gửi URL ảnh hợp lệ.', 400);
    }
    merged = body.replace === true ? incoming : [...existingImages, ...incoming];
  }

  const normalized = normalizeImageUrls(merged, {
    maxCount: MAX_IMAGES_PER_LISTING,
    ownerUserId: req.user.id
  });
  if (!normalized.ok) {
    return fail(res, normalized.error, 400);
  }

  const { data: updated, error: updateError } = await db
    .from('listings')
    .update({ images: normalized.images })
    .eq('id', listing.id)
    .select(LISTING_SELECT)
    .single();

  if (updateError) {
    console.error('POST /api/listings/:id/images error:', updateError);
    return fail(res, 'Không thể lưu danh sách URL ảnh.');
  }

  const [formatted] = formatListingsResponse([updated], {
    viewerId: req.user.id,
    includeContactPhone: true
  });

  return res.status(201).json({ item: formatted, images: formatted.images });
});

app.delete('/api/listings/:id/images/:imageId', auth, async (req, res) => {
  const { id, imageId } = req.params;
  if (!isValidUuid(id)) return fail(res, 'Mã tin đăng không hợp lệ.', 400);

  const { data: listing, error } = await db
    .from('listings')
    .select('*')
    .eq('id', id)
    .maybeSingle();

  if (error) return fail(res, 'Không thể tải tin đăng.');
  if (!listing) return fail(res, 'Không tìm thấy tin đăng.', 404);
  if (!isOwnerOf(listing, req.user.id)) {
    return fail(res, 'Bạn không có quyền xóa ảnh của tin đăng này.', 403);
  }

  const existingImages = Array.isArray(listing.images) ? listing.images : [];
  const target = existingImages.find(img => img.id === imageId);
  if (!target) {
    return fail(res, 'Không tìm thấy hình ảnh.', 404);
  }

  const remaining = existingImages.filter(img => img.id !== imageId);
  if (remaining.length > 0 && !remaining.some(img => img.is_cover)) {
    remaining[0].is_cover = true;
  }

  const { data: updated, error: updateError } = await db
    .from('listings')
    .update({ images: remaining })
    .eq('id', listing.id)
    .select(LISTING_SELECT)
    .single();

  if (updateError) return fail(res, 'Không thể cập nhật danh sách ảnh.');

  if (target.public_id && isOwnedCloudinaryPublicId(target.public_id, req.user.id)) {
    deleteFromCloudinary(target.public_id).catch(() => {});
  }

  const [formatted] = formatListingsResponse([updated], {
    viewerId: req.user.id,
    includeContactPhone: true
  });

  return res.json({ item: formatted, images: formatted.images });
});

app.patch('/api/listings/:id/images/:imageId/cover', auth, async (req, res) => {
  const { id, imageId } = req.params;
  if (!isValidUuid(id)) return fail(res, 'Mã tin đăng không hợp lệ.', 400);

  const { data: listing, error } = await db
    .from('listings')
    .select('*')
    .eq('id', id)
    .maybeSingle();

  if (error) return fail(res, 'Không thể tải tin đăng.');
  if (!listing) return fail(res, 'Không tìm thấy tin đăng.', 404);
  if (!isOwnerOf(listing, req.user.id)) {
    return fail(res, 'Bạn không có quyền chỉnh sửa tin đăng này.', 403);
  }

  const existingImages = Array.isArray(listing.images) ? listing.images : [];
  if (!existingImages.some(img => img.id === imageId)) {
    return fail(res, 'Không tìm thấy hình ảnh.', 404);
  }

  const updatedImages = existingImages.map(img => ({
    ...img,
    is_cover: img.id === imageId
  }));

  const { data: updated, error: updateError } = await db
    .from('listings')
    .update({ images: updatedImages })
    .eq('id', listing.id)
    .select(LISTING_SELECT)
    .single();

  if (updateError) return fail(res, 'Không thể cập nhật ảnh đại diện.');

  const [formatted] = formatListingsResponse([updated], {
    viewerId: req.user.id,
    includeContactPhone: true
  });

  return res.json({ item: formatted, images: formatted.images });
});

// ==================== FAVORITES ====================
app.get('/api/favorites', auth, async (req, res) => {
  const { data, error } = await db
    .from('favorites')
    .select('listing_id')
    .eq('user_id', req.user.id);
  if (error) return fail(res, 'Không thể tải danh sách yêu thích.');
  return res.json({ listing_ids: (data || []).map(row => row.listing_id) });
});

app.post('/api/favorites/:listingId', auth, async (req, res) => {
  const { listingId } = req.params;
  if (!isValidUuid(listingId)) return fail(res, 'Mã tin đăng không hợp lệ.', 400);

  const { data: listing } = await db
    .from('listings')
    .select('id,status')
    .eq('id', listingId)
    .maybeSingle();
  if (!listing || listing.status !== 'ACTIVE') {
    return fail(res, 'Tin đăng không khả dụng.', 404);
  }

  const { error } = await db
    .from('favorites')
    .upsert(
      { user_id: req.user.id, listing_id: listingId },
      { onConflict: 'user_id,listing_id' }
    );
  if (error) return fail(res, 'Không thể lưu tin yêu thích.');
  return res.status(201).json({ ok: true });
});

app.delete('/api/favorites/:listingId', auth, async (req, res) => {
  const { listingId } = req.params;
  if (!isValidUuid(listingId)) return fail(res, 'Mã tin đăng không hợp lệ.', 400);
  const { error } = await db
    .from('favorites')
    .delete()
    .eq('user_id', req.user.id)
    .eq('listing_id', listingId);
  if (error) return fail(res, 'Không thể bỏ lưu tin yêu thích.');
  return res.json({ ok: true });
});

// ==================== PROFILE ====================
app.get('/api/profile/me', auth, async (req, res) => {
  const [{ data: user, error: userError }, { data: profile, error: profileError }] =
    await Promise.all([
      db
        .from('users')
        .select('name,email,email_verified,email_verified_at')
        .eq('id', req.user.id)
        .single(),
      db.from('profiles').select('*').eq('user_id', req.user.id).maybeSingle()
    ]);
  if (userError || profileError) return fail(res, 'Không thể tải hồ sơ.');
  return res.json({
    profile: {
      ...(profile || {}),
      name: user.name,
      email: user.email,
      email_verified: Boolean(user.email_verified),
      email_verified_at: user.email_verified_at || null
    }
  });
});

app.put('/api/profile/me', auth, async (req, res) => {
  // Never allow client to modify email_verified / email_verified_at directly.
  const { name, phone, gender, occupation, bio, habits } = req.body || {};
  if (name?.trim()) {
    const { error } = await db
      .from('users')
      .update({ name: name.trim() })
      .eq('id', req.user.id);
    if (error) return fail(res, 'Không thể cập nhật tên.');
  }
  const { error } = await db.from('profiles').upsert(
    {
      user_id: req.user.id,
      phone: phone || '',
      gender: gender || '',
      occupation: occupation || '',
      bio: bio || '',
      habits: habits || ''
    },
    { onConflict: 'user_id' }
  );
  if (error) return fail(res, 'Không thể lưu hồ sơ.');
  return res.json({ ok: true });
});

// ==================== CONVERSATIONS & REAL-TIME MESSAGES ====================
app.get('/api/conversations', auth, async (req, res) => {
  try {
    const conversations = await listConversations(db, req.user.id, {
      isOnlineFn: socketCtx.isOnline
    });
    return res.json({ conversations });
  } catch (err) {
    return fail(res, err.message || 'Không thể tải danh sách hội thoại.', err.status || 500);
  }
});

app.post('/api/conversations', auth, async (req, res) => {
  const partnerId = req.body?.partner_id || req.body?.receiver_id;
  try {
    // Allow accessing existing conversations; require phone verification to START a new one.
    if (isValidUuid(partnerId) && partnerId !== req.user.id) {
      const [userA, userB] =
        req.user.id < partnerId ? [req.user.id, partnerId] : [partnerId, req.user.id];
      const { data: existingConv } = await db
        .from('conversations')
        .select('id')
        .eq('user_a_id', userA)
        .eq('user_b_id', userB)
        .maybeSingle();

      if (!existingConv) {
        const gate = await requireVerifiedEmail(req.user.id, 'bắt đầu cuộc trò chuyện mới');
        if (!gate.ok) return fail(res, gate.error, gate.status, { code: gate.code });
      }
    }

    const { conversation, partner } = await getOrCreateConversation(db, req.user.id, partnerId);
    const list = await listConversations(db, req.user.id, { isOnlineFn: socketCtx.isOnline });
    const summary = list.find(c => c.id === conversation.id) || {
      id: conversation.id,
      partner_id: partner.id,
      partner_name: partner.name,
      last_message: conversation.last_message_body || '',
      last_sender_id: conversation.last_message_sender_id || null,
      last_at: conversation.last_message_at || conversation.created_at,
      unread_count: 0,
      online: socketCtx.isOnline(partner.id)
    };
    return res.status(200).json({ conversation: summary });
  } catch (err) {
    return fail(res, err.message || 'Không thể tạo cuộc trò chuyện.', err.status || 500);
  }
});

app.get('/api/conversations/:conversationId/messages', auth, async (req, res) => {
  try {
    const result = await getConversationMessages(db, req.params.conversationId, req.user.id, {
      before: req.query.before || '',
      limit: req.query.limit || 30
    });
    return res.json({
      messages: result.messages,
      has_more: result.hasMore,
      next_before: result.nextBefore
    });
  } catch (err) {
    return fail(res, err.message || 'Không thể tải lịch sử tin nhắn.', err.status || 500);
  }
});

app.post('/api/conversations/:conversationId/read', auth, async (req, res) => {
  try {
    const result = await markMessagesRead(db, {
      conversationId: req.params.conversationId,
      readerId: req.user.id
    });
    if (result.messageIds.length > 0 && result.senderId) {
      socketCtx.io.to(`user:${result.senderId}`).emit('message:read', {
        conversation_id: result.conversationId,
        reader_id: req.user.id,
        message_ids: result.messageIds,
        read_at: result.readAt
      });
    }
    socketCtx.io.to(`user:${req.user.id}`).emit('conversation:read', {
      conversation_id: result.conversationId,
      reader_id: req.user.id,
      read_at: result.readAt
    });
    return res.json({ ok: true, ...result });
  } catch (err) {
    return fail(res, err.message || 'Không thể đánh dấu đã xem.', err.status || 500);
  }
});

// Legacy-compatible REST message endpoints (backed by the same chatService + Socket.IO)
app.get('/api/messages', auth, async (req, res) => {
  try {
    const conversations = await listConversations(db, req.user.id, {
      isOnlineFn: socketCtx.isOnline
    });
    return res.json({ conversations });
  } catch {
    const { data, error } = await db
      .from('messages')
      .select('id,sender_id,receiver_id,body,created_at')
      .or(`sender_id.eq.${req.user.id},receiver_id.eq.${req.user.id}`)
      .order('created_at', { ascending: false })
      .limit(200);
    if (error) return fail(res, 'Không thể tải danh sách hội thoại.');

    const threads = new Map();
    for (const msg of data || []) {
      const partnerId = msg.sender_id === req.user.id ? msg.receiver_id : msg.sender_id;
      if (!threads.has(partnerId)) {
        threads.set(partnerId, {
          partner_id: partnerId,
          last_message: msg.body,
          last_sender_id: msg.sender_id,
          last_at: msg.created_at,
          unread_count: 0,
          online: socketCtx.isOnline(partnerId)
        });
      }
    }
    const partnerIds = [...threads.keys()];
    let usersById = new Map();
    if (partnerIds.length > 0) {
      const { data: users } = await db.from('users').select('id,name').in('id', partnerIds);
      usersById = new Map((users || []).map(u => [u.id, u.name]));
    }
    return res.json({
      conversations: [...threads.values()].map(t => ({
        ...t,
        partner_name: usersById.get(t.partner_id) || 'Thành viên RoomMate'
      }))
    });
  }
});

app.get('/api/messages/:userId', auth, async (req, res) => {
  const other = req.params.userId;
  if (!isValidUuid(other)) return fail(res, 'Mã người dùng không hợp lệ.', 400);

  const { data, error } = await db
    .from('messages')
    .select('*')
    .or(
      `and(sender_id.eq.${req.user.id},receiver_id.eq.${other}),and(sender_id.eq.${other},receiver_id.eq.${req.user.id})`
    )
    .order('created_at', { ascending: true });
  if (error) return fail(res, 'Không thể tải tin nhắn.');
  return res.json({ messages: data || [] });
});

app.post('/api/messages', auth, async (req, res) => {
  const { conversation_id, receiver_id, body, client_temp_id } = req.body || {};
  try {
    // Require verified phone only when starting a brand-new conversation via receiver_id
    if (!conversation_id && isValidUuid(receiver_id) && receiver_id !== req.user.id) {
      const [userA, userB] =
        req.user.id < receiver_id ? [req.user.id, receiver_id] : [receiver_id, req.user.id];
      const { data: existingConv } = await db
        .from('conversations')
        .select('id')
        .eq('user_a_id', userA)
        .eq('user_b_id', userB)
        .maybeSingle();
      if (!existingConv) {
        const gate = await requireVerifiedEmail(req.user.id, 'bắt đầu cuộc trò chuyện mới');
        if (!gate.ok) return fail(res, gate.error, gate.status, { code: gate.code });
      }
    }

    const result = await persistMessage(db, {
      senderId: req.user.id,
      conversationId: conversation_id || null,
      receiverId: receiver_id || null,
      body,
      clientTempId: client_temp_id || null
    });

    let { message } = result;
    const { conversation, receiverId: targetReceiverId, duplicate } = result;

    if (!duplicate) {
      if (socketCtx.isOnline(targetReceiverId)) {
        const delivered = await markMessagesDelivered(db, {
          conversationId: conversation.id,
          receiverId: targetReceiverId,
          messageIds: [message.id]
        });
        if (delivered.length > 0) {
          message = { ...message, status: 'DELIVERED', delivered_at: delivered[0].delivered_at };
        }
      }
      socketCtx.io.to(`user:${targetReceiverId}`).emit('message:new', {
        message,
        conversation_id: conversation.id
      });
      socketCtx.io.to(`user:${req.user.id}`).emit('message:sent', {
        message,
        conversation_id: conversation.id,
        client_temp_id: client_temp_id || null
      });
      createAndEmitNotification(db, socketCtx.io, {
        userId: targetReceiverId,
        actorId: req.user.id,
        type: 'message_new',
        title: 'Tin nhắn mới',
        content: message.body.slice(0, 120),
        referenceId: conversation.id,
        referenceType: 'conversation',
        data: { sender_id: req.user.id, conversation_id: conversation.id, message_id: message.id },
        dedupeKey: `msg:${message.id}`
      }).catch(() => {});
    }

    return res.status(duplicate ? 200 : 201).json({
      message,
      conversation_id: conversation.id,
      duplicate
    });
  } catch (err) {
    return fail(res, err.message || 'Không thể gửi tin nhắn.', err.status || 500);
  }
});

// ==================== VIEWING APPOINTMENTS (TENANT) ====================
app.post('/api/appointments', auth, async (req, res) => {
  const { listing_id, scheduled_at, message = '' } = req.body || {};
  try {
    const appointment = await appointmentService.createAppointment(db, {
      tenantId: req.user.id,
      listingId: listing_id,
      scheduledAt: scheduled_at,
      message
    });

    await createAndEmitNotification(db, socketCtx.io, {
      userId: appointment.landlord_id,
      actorId: req.user.id,
      type: 'appointment_created',
      title: 'Yêu cầu xem phòng mới',
      content: `${appointment.tenant_name} muốn xem phòng "${appointment.listing?.title || ''}" lúc ${formatVNTime(appointment.scheduled_at)}.`,
      referenceId: appointment.id,
      referenceType: 'appointment',
      data: { appointment_id: appointment.id, listing_id: appointment.listing_id, role: 'landlord' },
      dedupeKey: `appt_created:${appointment.id}`
    });

    return res.status(201).json({ appointment });
  } catch (err) {
    return fail(res, err.message || 'Không thể đặt lịch xem phòng.', err.status || 500, {
      ...(err.code ? { code: err.code } : {})
    });
  }
});

app.get('/api/appointments/my', auth, async (req, res) => {
  try {
    const appointments = await appointmentService.listTenantAppointments(db, req.user.id, {
      status: req.query.status || 'all'
    });
    return res.json({ appointments });
  } catch (err) {
    return fail(res, err.message || 'Không thể tải danh sách lịch hẹn.', err.status || 500);
  }
});

app.get('/api/appointments/:id', auth, async (req, res) => {
  try {
    const appointment = await appointmentService.getAppointmentById(
      db,
      req.params.id,
      req.user.id
    );
    return res.json({ appointment });
  } catch (err) {
    return fail(res, err.message || 'Không thể tải lịch hẹn.', err.status || 500);
  }
});

app.patch('/api/appointments/:id/cancel', auth, async (req, res) => {
  try {
    const appointment = await appointmentService.cancelAppointment(db, {
      appointmentId: req.params.id,
      tenantId: req.user.id,
      cancellationReason: req.body?.cancellation_reason || req.body?.reason || ''
    });

    await createAndEmitNotification(db, socketCtx.io, {
      userId: appointment.landlord_id,
      actorId: req.user.id,
      type: 'appointment_cancelled',
      title: 'Người thuê đã hủy lịch xem phòng',
      content: `${appointment.tenant_name} đã hủy lịch xem "${appointment.listing?.title || ''}" (${formatVNTime(appointment.scheduled_at)}).`,
      referenceId: appointment.id,
      referenceType: 'appointment',
      data: { appointment_id: appointment.id, listing_id: appointment.listing_id, role: 'landlord' },
      dedupeKey: `appt_cancelled:${appointment.id}`
    });

    return res.json({ appointment });
  } catch (err) {
    return fail(res, err.message || 'Không thể hủy lịch hẹn.', err.status || 500);
  }
});

app.patch('/api/appointments/:id/accept-reschedule', auth, async (req, res) => {
  try {
    const appointment = await appointmentService.acceptReschedule(db, {
      appointmentId: req.params.id,
      tenantId: req.user.id
    });

    await createAndEmitNotification(db, socketCtx.io, {
      userId: appointment.landlord_id,
      actorId: req.user.id,
      type: 'appointment_reschedule_accepted',
      title: 'Người thuê đã đồng ý đổi lịch',
      content: `${appointment.tenant_name} đã xác nhận lịch xem mới lúc ${formatVNTime(appointment.scheduled_at)} cho "${appointment.listing?.title || ''}".`,
      referenceId: appointment.id,
      referenceType: 'appointment',
      data: { appointment_id: appointment.id, listing_id: appointment.listing_id, role: 'landlord' },
      dedupeKey: `appt_resched_ok:${appointment.id}:${appointment.scheduled_at}`
    });

    return res.json({ appointment });
  } catch (err) {
    return fail(res, err.message || 'Không thể chấp nhận đề xuất đổi lịch.', err.status || 500, {
      ...(err.code ? { code: err.code } : {})
    });
  }
});

app.patch('/api/appointments/:id/reject-reschedule', auth, async (req, res) => {
  try {
    const appointment = await appointmentService.rejectReschedule(db, {
      appointmentId: req.params.id,
      tenantId: req.user.id,
      cancellationReason: req.body?.cancellation_reason || req.body?.reason || ''
    });

    await createAndEmitNotification(db, socketCtx.io, {
      userId: appointment.landlord_id,
      actorId: req.user.id,
      type: 'appointment_reschedule_rejected',
      title: 'Người thuê từ chối đề xuất đổi lịch',
      content: `${appointment.tenant_name} đã từ chối đổi lịch xem "${appointment.listing?.title || ''}".`,
      referenceId: appointment.id,
      referenceType: 'appointment',
      data: { appointment_id: appointment.id, listing_id: appointment.listing_id, role: 'landlord' },
      dedupeKey: `appt_resched_no:${appointment.id}`
    });

    return res.json({ appointment });
  } catch (err) {
    return fail(res, err.message || 'Không thể từ chối đề xuất đổi lịch.', err.status || 500);
  }
});

// ==================== VIEWING APPOINTMENTS (LANDLORD) ====================
app.get('/api/landlord/appointments', auth, async (req, res) => {
  try {
    const appointments = await appointmentService.listLandlordAppointments(db, req.user.id, {
      status: req.query.status || 'all',
      listingId: req.query.listing_id || '',
      date: req.query.date || ''
    });
    return res.json({ appointments });
  } catch (err) {
    return fail(res, err.message || 'Không thể tải danh sách lịch xem phòng.', err.status || 500);
  }
});

app.patch('/api/landlord/appointments/:id/confirm', auth, async (req, res) => {
  try {
    const appointment = await appointmentService.confirmAppointment(db, {
      appointmentId: req.params.id,
      landlordId: req.user.id,
      landlordNote: req.body?.landlord_note || ''
    });

    await createAndEmitNotification(db, socketCtx.io, {
      userId: appointment.tenant_id,
      actorId: req.user.id,
      type: 'appointment_confirmed',
      title: 'Lịch xem phòng đã được xác nhận',
      content: `Chủ trọ đã xác nhận lịch xem "${appointment.listing?.title || ''}" lúc ${formatVNTime(appointment.scheduled_at)}.`,
      referenceId: appointment.id,
      referenceType: 'appointment',
      data: { appointment_id: appointment.id, listing_id: appointment.listing_id, role: 'tenant' },
      dedupeKey: `appt_confirmed:${appointment.id}`
    });

    return res.json({ appointment });
  } catch (err) {
    return fail(res, err.message || 'Không thể xác nhận lịch hẹn.', err.status || 500, {
      ...(err.code ? { code: err.code } : {})
    });
  }
});

app.patch('/api/landlord/appointments/:id/reject', auth, async (req, res) => {
  try {
    const appointment = await appointmentService.rejectAppointment(db, {
      appointmentId: req.params.id,
      landlordId: req.user.id,
      rejectionReason: req.body?.rejection_reason || req.body?.reason || ''
    });

    await createAndEmitNotification(db, socketCtx.io, {
      userId: appointment.tenant_id,
      actorId: req.user.id,
      type: 'appointment_rejected',
      title: 'Lịch xem phòng bị từ chối',
      content: `Chủ trọ đã từ chối lịch xem "${appointment.listing?.title || ''}". Lý do: ${appointment.rejection_reason}`,
      referenceId: appointment.id,
      referenceType: 'appointment',
      data: { appointment_id: appointment.id, listing_id: appointment.listing_id, role: 'tenant' },
      dedupeKey: `appt_rejected:${appointment.id}`
    });

    return res.json({ appointment });
  } catch (err) {
    return fail(res, err.message || 'Không thể từ chối lịch hẹn.', err.status || 500);
  }
});

app.patch('/api/landlord/appointments/:id/reschedule', auth, async (req, res) => {
  try {
    const appointment = await appointmentService.proposeReschedule(db, {
      appointmentId: req.params.id,
      landlordId: req.user.id,
      proposedAt: req.body?.proposed_at,
      landlordNote: req.body?.landlord_note || ''
    });

    await createAndEmitNotification(db, socketCtx.io, {
      userId: appointment.tenant_id,
      actorId: req.user.id,
      type: 'appointment_reschedule_proposed',
      title: 'Chủ trọ đề xuất đổi lịch xem phòng',
      content: `Thời gian đề xuất mới cho "${appointment.listing?.title || ''}": ${formatVNTime(appointment.proposed_at)}.`,
      referenceId: appointment.id,
      referenceType: 'appointment',
      data: { appointment_id: appointment.id, listing_id: appointment.listing_id, role: 'tenant' },
      dedupeKey: `appt_resched_prop:${appointment.id}:${appointment.proposed_at}`
    });

    return res.json({ appointment });
  } catch (err) {
    return fail(res, err.message || 'Không thể đề xuất đổi lịch.', err.status || 500, {
      ...(err.code ? { code: err.code } : {})
    });
  }
});

app.patch('/api/landlord/appointments/:id/complete', auth, async (req, res) => {
  try {
    const appointment = await appointmentService.completeAppointment(db, {
      appointmentId: req.params.id,
      landlordId: req.user.id
    });

    await createAndEmitNotification(db, socketCtx.io, {
      userId: appointment.tenant_id,
      actorId: req.user.id,
      type: 'appointment_completed',
      title: 'Buổi xem phòng đã hoàn thành',
      content: `Chủ trọ đã đánh dấu hoàn thành lịch xem "${appointment.listing?.title || ''}".`,
      referenceId: appointment.id,
      referenceType: 'appointment',
      data: { appointment_id: appointment.id, listing_id: appointment.listing_id, role: 'tenant' },
      dedupeKey: `appt_completed:${appointment.id}`
    });

    return res.json({ appointment });
  } catch (err) {
    return fail(res, err.message || 'Không thể hoàn thành lịch hẹn.', err.status || 500);
  }
});

// ==================== REVIEWS & RATINGS ====================
app.get('/api/listings/:id/reviews', optionalAuth, async (req, res) => {
  try {
    const result = await reviewService.listReviewsForListing(db, req.params.id, {
      sort: req.query.sort || 'newest',
      viewerId: req.user?.id || null
    });
    return res.json(result);
  } catch (err) {
    return fail(res, err.message || 'Không thể tải đánh giá.', err.status || 500);
  }
});

app.post('/api/listings/:id/reviews', auth, async (req, res) => {
  const { rating, content = '', images = [] } = req.body || {};
  try {
    const { review, landlord_id, listing_title } = await reviewService.createReview(db, {
      listingId: req.params.id,
      reviewerId: req.user.id,
      rating,
      content,
      images
    });

    createAndEmitNotification(db, socketCtx.io, {
      userId: landlord_id,
      actorId: req.user.id,
      type: 'listing_reviewed',
      title: 'Phòng trọ nhận được đánh giá mới',
      content: `${review.reviewer_name} đã đánh giá ${review.rating}★ cho "${listing_title}".`,
      referenceId: req.params.id,
      referenceType: 'listing',
      data: { listing_id: req.params.id, review_id: review.id },
      dedupeKey: `review:${review.id}`
    }).catch(() => {});

    return res.status(201).json({ review });
  } catch (err) {
    return fail(res, err.message || 'Không thể gửi đánh giá.', err.status || 500, {
      ...(err.code ? { code: err.code } : {})
    });
  }
});

app.patch('/api/reviews/:id', auth, async (req, res) => {
  const { rating, content, images } = req.body || {};
  try {
    const review = await reviewService.updateReview(db, {
      reviewId: req.params.id,
      reviewerId: req.user.id,
      rating,
      content,
      images
    });
    return res.json({ review });
  } catch (err) {
    return fail(res, err.message || 'Không thể cập nhật đánh giá.', err.status || 500);
  }
});

app.delete('/api/reviews/:id', auth, async (req, res) => {
  try {
    const result = await reviewService.deleteReview(db, {
      reviewId: req.params.id,
      reviewerId: req.user.id
    });
    return res.json(result);
  } catch (err) {
    return fail(res, err.message || 'Không thể xóa đánh giá.', err.status || 500);
  }
});

app.post('/api/reviews/:id/reply', auth, async (req, res) => {
  try {
    const { reply, reviewer_id, listing_id, listing_title } = await reviewService.createReply(db, {
      reviewId: req.params.id,
      landlordId: req.user.id,
      content: req.body?.content
    });

    createAndEmitNotification(db, socketCtx.io, {
      userId: reviewer_id,
      actorId: req.user.id,
      type: 'review_replied',
      title: 'Chủ trọ đã phản hồi đánh giá của bạn',
      content: `${reply.landlord_name} đã trả lời nhận xét của bạn về "${listing_title}".`,
      referenceId: listing_id,
      referenceType: 'listing',
      data: { listing_id, review_id: req.params.id },
      dedupeKey: `review_reply:${reply.id}`
    }).catch(() => {});

    return res.status(201).json({ reply });
  } catch (err) {
    return fail(res, err.message || 'Không thể gửi phản hồi.', err.status || 500);
  }
});

app.patch('/api/reviews/:id/reply', auth, async (req, res) => {
  try {
    const reply = await reviewService.updateReply(db, {
      reviewId: req.params.id,
      landlordId: req.user.id,
      content: req.body?.content
    });
    return res.json({ reply });
  } catch (err) {
    return fail(res, err.message || 'Không thể cập nhật phản hồi.', err.status || 500);
  }
});

app.delete('/api/reviews/:id/reply', auth, async (req, res) => {
  try {
    const result = await reviewService.deleteReply(db, {
      reviewId: req.params.id,
      landlordId: req.user.id
    });
    return res.json(result);
  } catch (err) {
    return fail(res, err.message || 'Không thể xóa phản hồi.', err.status || 500);
  }
});

app.post('/api/reviews/:id/report', auth, async (req, res) => {
  try {
    const report = await reviewService.reportReview(db, {
      reviewId: req.params.id,
      reporterId: req.user.id,
      reason: req.body?.reason,
      description: req.body?.description || ''
    });
    return res.status(201).json({ report });
  } catch (err) {
    return fail(res, err.message || 'Không thể gửi báo cáo.', err.status || 500);
  }
});

// ==================== ROOMMATE MATCHING ====================
app.get('/api/roommate/profile/me', auth, async (req, res) => {
  try {
    const profile = await roommateService.getMyProfile(db, req.user.id);
    return res.json({ profile });
  } catch (err) {
    return fail(res, err.message || 'Không thể tải hồ sơ tìm bạn.', err.status || 500);
  }
});

app.post('/api/roommate/profile', auth, async (req, res) => {
  try {
    const profile = await roommateService.createOrUpsertProfile(db, req.user.id, req.body || {});
    return res.status(201).json({ profile });
  } catch (err) {
    return fail(res, err.message || 'Không thể tạo hồ sơ tìm bạn.', err.status || 500);
  }
});

app.patch('/api/roommate/profile', auth, async (req, res) => {
  try {
    const profile = await roommateService.updateProfile(db, req.user.id, req.body || {});
    return res.json({ profile });
  } catch (err) {
    return fail(res, err.message || 'Không thể cập nhật hồ sơ tìm bạn.', err.status || 500);
  }
});

app.patch('/api/roommate/profile/status', auth, async (req, res) => {
  try {
    const profile = await roommateService.updateProfileStatus(db, req.user.id, req.body || {});
    return res.json({ profile });
  } catch (err) {
    return fail(res, err.message || 'Không thể cập nhật trạng thái hồ sơ.', err.status || 500);
  }
});

app.delete('/api/roommate/profile', auth, async (req, res) => {
  try {
    const result = await roommateService.deleteProfile(db, req.user.id);
    return res.json(result);
  } catch (err) {
    return fail(res, err.message || 'Không thể xóa hồ sơ tìm bạn.', err.status || 500);
  }
});

app.get('/api/roommate/discover', optionalAuth, async (req, res) => {
  try {
    const result = await roommateService.discoverProfiles(db, req.user?.id || null, req.query || {});
    return res.json(result);
  } catch (err) {
    return fail(res, err.message || 'Không thể tải danh sách hồ sơ.', err.status || 500);
  }
});

app.get('/api/roommate/profiles/:id', optionalAuth, async (req, res) => {
  try {
    const result = await roommateService.getProfileById(db, req.params.id, req.user?.id || null);
    return res.json(result);
  } catch (err) {
    return fail(res, err.message || 'Không thể tải chi tiết hồ sơ.', err.status || 500);
  }
});

app.get('/api/roommate/matches', auth, async (req, res) => {
  try {
    const result = await roommateService.getMatches(db, req.user.id);
    return res.json(result);
  } catch (err) {
    return fail(res, err.message || 'Không thể tải danh sách gợi ý phù hợp.', err.status || 500);
  }
});

app.post('/api/roommate/requests', auth, async (req, res) => {
  try {
    const { request } = await roommateService.sendRequest(db, {
      senderId: req.user.id,
      receiverId: req.body?.receiver_id,
      message: req.body?.message || ''
    });

    await createAndEmitNotification(db, socketCtx.io, {
      userId: request.receiver_id,
      actorId: req.user.id,
      type: 'roommate_request',
      title: 'Lời mời kết nối bạn ở cùng',
      content: `${request.sender_name} đã gửi cho bạn lời mời kết nối ở cùng.`,
      referenceId: request.id,
      referenceType: 'roommate',
      data: { request_id: request.id, sender_id: req.user.id },
      dedupeKey: `roommate_request:${request.id}`
    });

    return res.status(201).json({ request });
  } catch (err) {
    return fail(res, err.message || 'Không thể gửi lời mời kết nối.', err.status || 500);
  }
});

app.get('/api/roommate/requests/received', auth, async (req, res) => {
  try {
    const items = await roommateService.listRequests(db, req.user.id, 'received');
    return res.json({ items });
  } catch (err) {
    return fail(res, err.message || 'Không thể tải lời mời nhận được.', err.status || 500);
  }
});

app.get('/api/roommate/requests/sent', auth, async (req, res) => {
  try {
    const items = await roommateService.listRequests(db, req.user.id, 'sent');
    return res.json({ items });
  } catch (err) {
    return fail(res, err.message || 'Không thể tải lời mời đã gửi.', err.status || 500);
  }
});

app.patch('/api/roommate/requests/:id/accept', auth, async (req, res) => {
  try {
    const result = await roommateService.acceptRequest(db, {
      requestId: req.params.id,
      userId: req.user.id
    });

    await createAndEmitNotification(db, socketCtx.io, {
      userId: result.sender_id,
      actorId: req.user.id,
      type: 'roommate_accepted',
      title: 'Lời mời kết nối được chấp nhận',
      content: `${result.accepter_name} đã đồng ý kết nối ở cùng với bạn.`,
      referenceId: result.connection.id,
      referenceType: 'roommate',
      data: {
        connection_id: result.connection.id,
        conversation_id: result.conversation_id
      },
      dedupeKey: `roommate_accepted:${req.params.id}`
    });

    return res.json(result);
  } catch (err) {
    return fail(res, err.message || 'Không thể chấp nhận lời mời.', err.status || 500);
  }
});

app.patch('/api/roommate/requests/:id/reject', auth, async (req, res) => {
  try {
    const result = await roommateService.rejectRequest(db, {
      requestId: req.params.id,
      userId: req.user.id
    });

    await createAndEmitNotification(db, socketCtx.io, {
      userId: result.sender_id,
      actorId: req.user.id,
      type: 'roommate_rejected',
      title: 'Lời mời kết nối chưa được chấp nhận',
      content: `${result.rejecter_name} đã từ chối lời mời kết nối ở cùng của bạn.`,
      referenceId: req.params.id,
      referenceType: 'roommate',
      data: { request_id: req.params.id },
      dedupeKey: `roommate_rejected:${req.params.id}`
    });

    return res.json(result);
  } catch (err) {
    return fail(res, err.message || 'Không thể từ chối lời mời.', err.status || 500);
  }
});

app.patch('/api/roommate/requests/:id/cancel', auth, async (req, res) => {
  try {
    const result = await roommateService.cancelRequest(db, {
      requestId: req.params.id,
      userId: req.user.id
    });
    return res.json(result);
  } catch (err) {
    return fail(res, err.message || 'Không thể hủy lời mời.', err.status || 500);
  }
});

app.get('/api/roommate/connections', auth, async (req, res) => {
  try {
    const items = await roommateService.listConnections(db, req.user.id);
    return res.json({ items });
  } catch (err) {
    return fail(res, err.message || 'Không thể tải danh sách kết nối.', err.status || 500);
  }
});

app.delete('/api/roommate/connections/:id', auth, async (req, res) => {
  try {
    const result = await roommateService.removeConnection(db, {
      connectionId: req.params.id,
      userId: req.user.id
    });
    return res.json(result);
  } catch (err) {
    return fail(res, err.message || 'Không thể hủy kết nối.', err.status || 500);
  }
});

app.post('/api/roommate/groups', auth, async (req, res) => {
  try {
    const { group, invited_ids } = await roommateService.createGroup(db, req.user.id, req.body || {});
    for (const targetId of invited_ids) {
      await createAndEmitNotification(db, socketCtx.io, {
        userId: targetId,
        actorId: req.user.id,
        type: 'group_invite',
        title: 'Lời mời tham gia nhóm tìm phòng',
        content: `Bạn được mời tham gia nhóm "${group.name}".`,
        referenceId: group.id,
        referenceType: 'roommate_group',
        data: { group_id: group.id },
        dedupeKey: `group_invite:${group.id}:${targetId}`
      });
    }
    return res.status(201).json({ group, invited_ids });
  } catch (err) {
    return fail(res, err.message || 'Không thể tạo nhóm tìm phòng.', err.status || 500);
  }
});

app.get('/api/roommate/groups', auth, async (req, res) => {
  try {
    const items = await roommateService.listGroups(db, req.user.id);
    return res.json({ items });
  } catch (err) {
    return fail(res, err.message || 'Không thể tải danh sách nhóm.', err.status || 500);
  }
});

app.get('/api/roommate/groups/:id', auth, async (req, res) => {
  try {
    const result = await roommateService.getGroupDetail(db, req.params.id, req.user.id);
    return res.json(result);
  } catch (err) {
    return fail(res, err.message || 'Không thể tải thông tin nhóm.', err.status || 500);
  }
});

app.patch('/api/roommate/groups/:id', auth, async (req, res) => {
  try {
    const group = await roommateService.updateGroup(db, req.params.id, req.user.id, req.body || {});
    return res.json({ group });
  } catch (err) {
    return fail(res, err.message || 'Không thể cập nhật nhóm.', err.status || 500);
  }
});

app.post('/api/roommate/groups/:id/invite', auth, async (req, res) => {
  try {
    const targetUserId = req.body?.user_id;
    const result = await roommateService.inviteToGroup(db, {
      groupId: req.params.id,
      inviterId: req.user.id,
      targetUserId
    });
    await createAndEmitNotification(db, socketCtx.io, {
      userId: targetUserId,
      actorId: req.user.id,
      type: 'group_invite',
      title: 'Lời mời tham gia nhóm tìm phòng',
      content: `Bạn được mời tham gia nhóm "${result.group_name}".`,
      referenceId: req.params.id,
      referenceType: 'roommate_group',
      data: { group_id: req.params.id },
      dedupeKey: `group_invite:${req.params.id}:${targetUserId}`
    });
    return res.status(201).json(result);
  } catch (err) {
    return fail(res, err.message || 'Không thể gửi lời mời vào nhóm.', err.status || 500);
  }
});

app.patch('/api/roommate/groups/:id/members/:userId/accept', auth, async (req, res) => {
  try {
    const result = await roommateService.acceptGroupInvite(db, {
      groupId: req.params.id,
      userId: req.user.id,
      targetUserId: req.params.userId
    });
    for (const uid of result.notify_user_ids) {
      await createAndEmitNotification(db, socketCtx.io, {
        userId: uid,
        actorId: req.user.id,
        type: 'group_member_joined',
        title: 'Thành viên mới tham gia nhóm',
        content: 'Một thành viên vừa chấp nhận lời mời tham gia nhóm tìm phòng.',
        referenceId: req.params.id,
        referenceType: 'roommate_group',
        data: { group_id: req.params.id },
        dedupeKey: `group_member_joined:${req.params.id}:${req.user.id}:${uid}`
      });
    }
    return res.json({ ok: true });
  } catch (err) {
    return fail(res, err.message || 'Không thể chấp nhận lời mời nhóm.', err.status || 500);
  }
});

app.delete('/api/roommate/groups/:id/members/:userId', auth, async (req, res) => {
  try {
    const result = await roommateService.removeGroupMember(db, {
      groupId: req.params.id,
      actorId: req.user.id,
      targetUserId: req.params.userId
    });
    return res.json(result);
  } catch (err) {
    return fail(res, err.message || 'Không thể xóa thành viên.', err.status || 500);
  }
});

app.get('/api/roommate/groups/:id/listings', auth, async (req, res) => {
  try {
    const items = await roommateService.getGroupRecommendedListings(db, req.params.id, req.user.id);
    return res.json({ items });
  } catch (err) {
    return fail(res, err.message || 'Không thể tải phòng gợi ý cho nhóm.', err.status || 500);
  }
});

app.post('/api/roommate/groups/:id/favorites', auth, async (req, res) => {
  try {
    const result = await roommateService.addGroupFavorite(db, {
      groupId: req.params.id,
      userId: req.user.id,
      listingId: req.body?.listing_id
    });
    for (const uid of result.notify_user_ids) {
      await createAndEmitNotification(db, socketCtx.io, {
        userId: uid,
        actorId: req.user.id,
        type: 'group_listing_shared',
        title: `Phòng mới trong nhóm ${result.group_name}`,
        content: `Đã lưu phòng "${result.listing_title}" vào danh sách yêu thích chung.`,
        referenceId: req.params.id,
        referenceType: 'roommate_group',
        data: { group_id: req.params.id, listing_id: req.body?.listing_id },
        dedupeKey: `group_fav:${req.params.id}:${req.body?.listing_id}:${uid}`
      });
    }
    return res.status(201).json({ ok: true });
  } catch (err) {
    return fail(res, err.message || 'Không thể lưu phòng vào nhóm.', err.status || 500);
  }
});

app.delete('/api/roommate/groups/:id/favorites/:listingId', auth, async (req, res) => {
  try {
    const result = await roommateService.removeGroupFavorite(db, {
      groupId: req.params.id,
      userId: req.user.id,
      listingId: req.params.listingId
    });
    return res.json(result);
  } catch (err) {
    return fail(res, err.message || 'Không thể bỏ lưu phòng khỏi nhóm.', err.status || 500);
  }
});

// ==================== NOTIFICATIONS ====================
app.get('/api/notifications', auth, async (req, res) => {
  try {
    const result = await listNotifications(db, req.user.id, {
      category: req.query.category || req.query.type || 'all',
      unreadOnly: req.query.unread === 'true' || req.query.unread === '1',
      page: req.query.page || 1,
      limit: req.query.limit || 20
    });
    return res.json(result);
  } catch (err) {
    return fail(res, err.message || 'Không thể tải thông báo.', err.status || 500);
  }
});

app.get('/api/notifications/unread-count', auth, async (req, res) => {
  try {
    const unread_count = await getUnreadNotificationCount(db, req.user.id);
    return res.json({ unread_count });
  } catch (err) {
    return fail(res, err.message || 'Không thể tải số lượng thông báo chưa đọc.', err.status || 500);
  }
});

app.patch('/api/notifications/read-all', auth, async (req, res) => {
  try {
    const result = await markAllNotificationsRead(db, req.user.id, socketCtx.io);
    return res.json(result);
  } catch (err) {
    return fail(res, err.message || 'Không thể cập nhật thông báo.', err.status || 500);
  }
});

app.patch('/api/notifications/:id/read', auth, async (req, res) => {
  if (!isValidUuid(req.params.id)) return fail(res, 'Mã thông báo không hợp lệ.', 400);
  try {
    const notification = await markNotificationRead(db, req.params.id, req.user.id, socketCtx.io);
    if (!notification) return fail(res, 'Không tìm thấy thông báo.', 404);
    return res.json({ notification });
  } catch (err) {
    return fail(res, err.message || 'Không thể cập nhật thông báo.', err.status || 500);
  }
});

app.delete('/api/notifications/:id', auth, async (req, res) => {
  if (!isValidUuid(req.params.id)) return fail(res, 'Mã thông báo không hợp lệ.', 400);
  try {
    const result = await deleteNotification(db, req.params.id, req.user.id, socketCtx.io);
    return res.json(result);
  } catch (err) {
    return fail(res, err.message || 'Không thể xóa thông báo.', err.status || 500);
  }
});

// ==================== UNREAD COUNT & E2EE CRYPTO KEYS (from main) ====================
app.get('/api/unread-count', auth, async (req, res) => {
  const { count, error } = await db
    .from('messages')
    .select('id', { count: 'exact', head: true })
    .eq('receiver_id', req.user.id)
    .neq('status', 'READ');
  if (error) return fail(res, 'Không thể tải số tin nhắn chưa đọc.');
  return res.json({ count: count || 0 });
});

// E2EE: máy chủ chỉ lưu khóa công khai và bản khóa riêng đã được mã hóa bằng Recovery Key.
app.get('/api/crypto/keys/me', auth, async (req, res) => {
  const { data, error } = await db
    .from('user_crypto_keys')
    .select('*')
    .eq('user_id', req.user.id)
    .maybeSingle();
  if (error) return fail(res, 'Không thể tải thông tin khóa mã hóa.');
  return res.json({ keys: data || null });
});

app.get('/api/crypto/keys/:userId', auth, async (req, res) => {
  if (!isValidUuid(req.params.userId)) {
    return fail(res, 'Mã người dùng không hợp lệ.', 400);
  }
  const { data, error } = await db
    .from('user_crypto_keys')
    .select('user_id,box_public_key,sign_public_key,key_version')
    .eq('user_id', req.params.userId)
    .maybeSingle();
  if (error) return fail(res, 'Không thể tải khóa công khai.');
  if (!data) return fail(res, 'Người dùng chưa thiết lập mã hóa đầu cuối.', 404);
  return res.json({ keys: data });
});

app.post('/api/crypto/keys', auth, async (req, res) => {
  const b = req.body || {};
  const fields = [
    'box_public_key',
    'sign_public_key',
    'encrypted_private_bundle',
    'recovery_salt',
    'recovery_nonce'
  ];
  if (fields.some(k => typeof b[k] !== 'string' || !b[k].length) || b.key_version !== 1) {
    return fail(res, 'Thông tin khóa mã hóa không hợp lệ.', 400);
  }
  const { data: existing, error: lookupError } = await db
    .from('user_crypto_keys')
    .select('user_id')
    .eq('user_id', req.user.id)
    .maybeSingle();
  if (lookupError) return fail(res, 'Không thể kiểm tra khóa mã hóa.');
  if (existing) {
    return fail(res, 'Tài khoản đã có bộ khóa mã hóa. Không thể ghi đè khóa hiện tại.', 409);
  }
  const { error } = await db
    .from('user_crypto_keys')
    .insert({
      user_id: req.user.id,
      ...Object.fromEntries(fields.map(k => [k, b[k]])),
      key_version: 1
    });
  if (error) return fail(res, 'Không thể lưu khóa mã hóa.');
  return res.status(201).json({ ok: true });
});

app.use((err, _req, res, _next) => {
  console.error('Unhandled API error:', err);
  if (err?.type === 'entity.parse.failed') {
    return fail(res, 'Dữ liệu JSON không hợp lệ.', 400);
  }
  return fail(res, 'Đã xảy ra lỗi máy chủ.', 500);
});

server.listen(PORT, () => console.log(`RoomMate API & Socket.IO running at http://localhost:${PORT}`));
