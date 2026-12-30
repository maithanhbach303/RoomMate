import { getOrCreateConversation } from '../chat/chatService.js';
import { createRateLimiter } from '../chat/presence.js';
import { cleanText, formatListingsResponse, isValidUuid } from '../listingHelpers.js';
import { calculateMatchScore } from './matchingAlgorithm.js';

const SEARCH_MODES = ['seeking_room', 'has_room'];
const PREFERRED_GENDERS = ['any', 'male', 'female'];
const LISTING_SELECT = '*,users!listings_landlord_id_fkey(id,name,created_at,email_verified)';

function httpError(message, status = 400, code = undefined) {
  const err = new Error(message);
  err.status = status;
  if (code) err.code = code;
  return err;
}

function orderPair(a, b) {
  return String(a) < String(b) ? [String(a), String(b)] : [String(b), String(a)];
}

function validateProfileInput(raw = {}, { isUpdate = false } = {}) {
  const out = {};

  if (!isUpdate || raw.title !== undefined) {
    out.title = cleanText(raw.title || '', 140);
  }
  if (!isUpdate || raw.bio !== undefined) {
    out.bio = cleanText(raw.bio || '', 2000);
  }
  if (!isUpdate || raw.age !== undefined) {
    if (raw.age === undefined || raw.age === null || raw.age === '') {
      out.age = null;
    } else {
      const age = Number(raw.age);
      if (!Number.isInteger(age) || age < 18 || age > 99) {
        throw httpError('Tuổi phải từ 18 đến 99.', 400);
      }
      out.age = age;
    }
  }
  if (!isUpdate || raw.show_age !== undefined) {
    out.show_age = Boolean(raw.show_age);
  }
  if (!isUpdate || raw.preferred_city !== undefined) {
    out.preferred_city = cleanText(raw.preferred_city || '', 120);
  }
  if (!isUpdate || raw.preferred_district !== undefined) {
    out.preferred_district = cleanText(raw.preferred_district || '', 120);
  }
  if (!isUpdate || raw.budget_min !== undefined) {
    const min = Number(raw.budget_min || 0);
    if (!Number.isFinite(min) || min < 0) throw httpError('Ngân sách tối thiểu không hợp lệ.', 400);
    out.budget_min = Math.round(min);
  }
  if (!isUpdate || raw.budget_max !== undefined) {
    const max = Number(raw.budget_max || 0);
    if (!Number.isFinite(max) || max < 0) throw httpError('Ngân sách tối đa không hợp lệ.', 400);
    out.budget_max = Math.round(max);
  }
  if (out.budget_min !== undefined && out.budget_max !== undefined && out.budget_max < out.budget_min) {
    throw httpError('Ngân sách tối đa phải lớn hơn hoặc bằng ngân sách tối thiểu.', 400);
  }
  if (!isUpdate || raw.move_in_date !== undefined) {
    if (!raw.move_in_date) {
      out.move_in_date = null;
    } else if (/^\d{4}-\d{2}-\d{2}$/.test(String(raw.move_in_date))) {
      out.move_in_date = String(raw.move_in_date);
    } else {
      throw httpError('Ngày chuyển vào không hợp lệ (YYYY-MM-DD).', 400);
    }
  }
  if (!isUpdate || raw.preferred_roommates !== undefined) {
    const num = Number(raw.preferred_roommates || 1);
    if (!Number.isInteger(num) || num < 1 || num > 10) {
      throw httpError('Số người muốn ở chung phải từ 1 đến 10.', 400);
    }
    out.preferred_roommates = num;
  }
  if (!isUpdate || raw.preferred_gender !== undefined) {
    const g = String(raw.preferred_gender || 'any');
    if (!PREFERRED_GENDERS.includes(g)) throw httpError('Giới tính mong muốn không hợp lệ.', 400);
    out.preferred_gender = g;
  }
  if (!isUpdate || raw.lifestyle_preferences !== undefined) {
    const lp = raw.lifestyle_preferences && typeof raw.lifestyle_preferences === 'object'
      ? raw.lifestyle_preferences
      : {};
    out.lifestyle_preferences = {
      schedule: cleanText(lp.schedule || '', 40),
      sleep_habit: cleanText(lp.sleep_habit || '', 40),
      cleanliness: cleanText(lp.cleanliness || '', 40),
      smoking: cleanText(lp.smoking || '', 20),
      pets: cleanText(lp.pets || '', 20),
      cooking: cleanText(lp.cooking || '', 40),
      hobbies: cleanText(lp.hobbies || '', 400)
    };
  }
  if (!isUpdate || raw.matching_preferences !== undefined) {
    const mp = raw.matching_preferences && typeof raw.matching_preferences === 'object'
      ? raw.matching_preferences
      : {};
    out.matching_preferences = {
      require_no_smoking: Boolean(mp.require_no_smoking),
      require_same_city: Boolean(mp.require_same_city),
      require_budget_overlap: Boolean(mp.require_budget_overlap),
      require_no_pets: Boolean(mp.require_no_pets)
    };
  }
  if (!isUpdate || raw.search_mode !== undefined) {
    const mode = String(raw.search_mode || 'seeking_room');
    if (!SEARCH_MODES.includes(mode)) throw httpError('Chế độ tìm bạn không hợp lệ.', 400);
    out.search_mode = mode;
  }
  if (!isUpdate || raw.listing_id !== undefined) {
    out.listing_id = raw.listing_id ? String(raw.listing_id).trim() : null;
  }
  if (!isUpdate || raw.cost_per_person !== undefined) {
    out.cost_per_person =
      raw.cost_per_person === null || raw.cost_per_person === ''
        ? null
        : Math.max(0, Math.round(Number(raw.cost_per_person) || 0));
  }
  if (!isUpdate || raw.spots_available !== undefined) {
    out.spots_available =
      raw.spots_available === null || raw.spots_available === ''
        ? null
        : Math.max(1, parseInt(raw.spots_available, 10) || 1);
  }
  if (!isUpdate || raw.roommate_requirements !== undefined) {
    out.roommate_requirements = cleanText(raw.roommate_requirements || '', 1500);
  }
  if (raw.is_active !== undefined) out.is_active = Boolean(raw.is_active);
  if (raw.is_hidden !== undefined) out.is_hidden = Boolean(raw.is_hidden);

  return out;
}

/**
 * Strips private user fields (email, phone) and hides age unless explicitly opted in.
 */
function sanitizePublicProfile(profile, userName = 'Thành viên RoomMate', linkedListing = null) {
  return {
    id: profile.id,
    user_id: profile.user_id,
    display_name: userName,
    title: profile.title || '',
    bio: profile.bio || '',
    age: profile.show_age ? profile.age : null,
    show_age: Boolean(profile.show_age),
    preferred_city: profile.preferred_city || '',
    preferred_district: profile.preferred_district || '',
    budget_min: Number(profile.budget_min || 0),
    budget_max: Number(profile.budget_max || 0),
    move_in_date: profile.move_in_date || null,
    preferred_roommates: Number(profile.preferred_roommates || 1),
    preferred_gender: profile.preferred_gender || 'any',
    lifestyle_preferences: profile.lifestyle_preferences || {},
    matching_preferences: profile.matching_preferences || {},
    search_mode: profile.search_mode || 'seeking_room',
    listing_id: profile.listing_id || null,
    linked_listing: linkedListing || null,
    cost_per_person:
      profile.cost_per_person !== null && profile.cost_per_person !== undefined
        ? Number(profile.cost_per_person)
        : null,
    spots_available:
      profile.spots_available !== null && profile.spots_available !== undefined
        ? Number(profile.spots_available)
        : null,
    roommate_requirements: profile.roommate_requirements || '',
    is_active: Boolean(profile.is_active),
    is_hidden: Boolean(profile.is_hidden),
    created_at: profile.created_at,
    updated_at: profile.updated_at
  };
}

async function enrichProfiles(db, rows = [], { myProfile = null, viewerId = null } = {}) {
  if (!rows.length) return [];

  const userIds = [...new Set(rows.map(r => r.user_id))];
  const listingIds = [...new Set(rows.map(r => r.listing_id).filter(Boolean))];

  const [{ data: users }, { data: listings }] = await Promise.all([
    db.from('users').select('id,name').in('id', userIds),
    listingIds.length
      ? db.from('listings').select('id,title,price,district,province,city,images,status').in('id', listingIds)
      : Promise.resolve({ data: [] })
  ]);

  const userMap = new Map((users || []).map(u => [u.id, u.name]));
  const listingMap = new Map(
    (listings || []).map(l => {
      const imgs = Array.isArray(l.images) ? l.images : [];
      return [
        l.id,
        {
          id: l.id,
          title: l.title,
          price: Number(l.price || 0),
          district: l.district || '',
          province: l.province || l.city || '',
          cover_image: imgs.find(i => i?.is_cover)?.url || imgs[0]?.url || '',
          status: l.status
        }
      ];
    })
  );

  // Fetch relationship status between viewer and listed users
  let connectionByPartner = new Map();
  let sentReqByReceiver = new Map();
  let recvReqBySender = new Map();
  if (viewerId) {
    const [{ data: conns }, { data: sent }, { data: recv }] = await Promise.all([
      db.from('roommate_connections').select('*').or(`user_one_id.eq.${viewerId},user_two_id.eq.${viewerId}`),
      db.from('roommate_requests').select('id,receiver_id,status').eq('sender_id', viewerId).eq('status', 'pending'),
      db.from('roommate_requests').select('id,sender_id,status').eq('receiver_id', viewerId).eq('status', 'pending')
    ]);
    for (const c of conns || []) {
      const partnerId = c.user_one_id === viewerId ? c.user_two_id : c.user_one_id;
      connectionByPartner.set(partnerId, c);
    }
    for (const r of sent || []) sentReqByReceiver.set(r.receiver_id, r);
    for (const r of recv || []) recvReqBySender.set(r.sender_id, r);
  }

  return rows.map(row => {
    const pub = sanitizePublicProfile(
      row,
      userMap.get(row.user_id) || 'Thành viên RoomMate',
      row.listing_id ? listingMap.get(row.listing_id) || null : null
    );

    const match = myProfile && row.user_id !== viewerId ? calculateMatchScore(myProfile, row) : null;
    const conn = connectionByPartner.get(row.user_id);
    const sentReq = sentReqByReceiver.get(row.user_id);
    const recvReq = recvReqBySender.get(row.user_id);

    let connection_status = 'none';
    let request_id = null;
    let conversation_id = null;
    if (conn) {
      connection_status = 'connected';
      conversation_id = conn.conversation_id || null;
    } else if (sentReq) {
      connection_status = 'sent_pending';
      request_id = sentReq.id;
    } else if (recvReq) {
      connection_status = 'received_pending';
      request_id = recvReq.id;
    }

    return {
      ...pub,
      match: match
        ? {
            score: match.score,
            reasons: match.reasons,
            passed_mandatory: match.passedMandatory,
            breakdown: match.breakdown
          }
        : null,
      connection_status,
      request_id,
      conversation_id
    };
  });
}

async function assertListingOwned(db, listingId, userId) {
  if (!isValidUuid(listingId)) throw httpError('Mã tin đăng không hợp lệ.', 400);
  const { data: listing, error } = await db
    .from('listings')
    .select('id,landlord_id,user_id,title')
    .eq('id', listingId)
    .maybeSingle();
  if (error || !listing) throw httpError('Không tìm thấy tin đăng đã chọn.', 404);
  if ((listing.landlord_id || listing.user_id) !== userId) {
    throw httpError('Bạn chỉ có thể liên kết với tin đăng do chính mình quản lý.', 403);
  }
  return listing;
}

export function createRoommateService() {
  const requestLimiter = createRateLimiter({ maxEvents: 15, windowMs: 15 * 60 * 1000 });

  async function getMyProfile(db, userId) {
    const { data, error } = await db
      .from('roommate_profiles')
      .select('*')
      .eq('user_id', userId)
      .maybeSingle();
    if (error) throw httpError('Không thể tải hồ sơ tìm bạn ở cùng.', 500);
    if (!data) return null;
    const { data: u } = await db.from('users').select('name').eq('id', userId).maybeSingle();
    let linkedListing = null;
    if (data.listing_id) {
      const { data: l } = await db
        .from('listings')
        .select('id,title,price,district,province,city,images,status')
        .eq('id', data.listing_id)
        .maybeSingle();
      if (l) {
        const imgs = Array.isArray(l.images) ? l.images : [];
        linkedListing = {
          id: l.id,
          title: l.title,
          price: Number(l.price || 0),
          district: l.district || '',
          province: l.province || l.city || '',
          cover_image: imgs.find(i => i?.is_cover)?.url || imgs[0]?.url || '',
          status: l.status
        };
      }
    }
    return {
      ...sanitizePublicProfile(data, u?.name || 'Bạn', linkedListing),
      age: data.age // owner can always see their own age while editing
    };
  }

  async function createOrUpsertProfile(db, userId, rawBody) {
    const input = validateProfileInput(rawBody, { isUpdate: false });
    if (input.search_mode === 'has_room' && input.listing_id) {
      await assertListingOwned(db, input.listing_id, userId);
    } else if (input.search_mode !== 'has_room') {
      input.listing_id = null;
    }

    const { data: existing } = await db
      .from('roommate_profiles')
      .select('id')
      .eq('user_id', userId)
      .maybeSingle();

    if (existing) {
      const { data: updated, error } = await db
        .from('roommate_profiles')
        .update(input)
        .eq('user_id', userId)
        .select('*')
        .single();
      if (error) throw httpError('Không thể cập nhật hồ sơ tìm bạn ở cùng.', 500);
      return getMyProfile(db, userId);
    }

    const { error } = await db
      .from('roommate_profiles')
      .insert({
        ...input,
        user_id: userId,
        is_active: input.is_active ?? true,
        is_hidden: input.is_hidden ?? false
      });
    if (error) throw httpError('Không thể tạo hồ sơ tìm bạn ở cùng.', 500);
    return getMyProfile(db, userId);
  }

  async function updateProfile(db, userId, rawBody) {
    const { data: existing } = await db
      .from('roommate_profiles')
      .select('*')
      .eq('user_id', userId)
      .maybeSingle();
    if (!existing) throw httpError('Bạn chưa tạo hồ sơ tìm bạn ở cùng.', 404);

    const input = validateProfileInput(rawBody, { isUpdate: true });
    const nextMin = input.budget_min ?? Number(existing.budget_min || 0);
    const nextMax = input.budget_max ?? Number(existing.budget_max || 0);
    if (nextMax < nextMin) {
      throw httpError('Ngân sách tối đa phải lớn hơn hoặc bằng ngân sách tối thiểu.', 400);
    }

    const nextMode = input.search_mode ?? existing.search_mode;
    if (nextMode === 'has_room' && input.listing_id) {
      await assertListingOwned(db, input.listing_id, userId);
    } else if (nextMode !== 'has_room') {
      input.listing_id = null;
    }

    const { error } = await db
      .from('roommate_profiles')
      .update(input)
      .eq('user_id', userId);
    if (error) throw httpError('Không thể cập nhật hồ sơ.', 500);
    return getMyProfile(db, userId);
  }

  async function updateProfileStatus(db, userId, { is_active, is_hidden }) {
    const updates = {};
    if (is_active !== undefined) updates.is_active = Boolean(is_active);
    if (is_hidden !== undefined) updates.is_hidden = Boolean(is_hidden);
    if (Object.keys(updates).length === 0) {
      throw httpError('Thiếu trạng thái cần cập nhật.', 400);
    }

    const { error } = await db
      .from('roommate_profiles')
      .update(updates)
      .eq('user_id', userId);
    if (error) throw httpError('Không thể cập nhật trạng thái hồ sơ.', 500);
    return getMyProfile(db, userId);
  }

  async function deleteProfile(db, userId) {
    const { error } = await db.from('roommate_profiles').delete().eq('user_id', userId);
    if (error) throw httpError('Không thể xóa hồ sơ.', 500);
    return { ok: true };
  }

  async function discoverProfiles(db, viewerId, query = {}) {
    const {
      q = '',
      city = '',
      district = '',
      minBudget = '',
      maxBudget = '',
      gender = '',
      search_mode = '',
      smoking = '',
      pets = '',
      schedule = '',
      page = '1',
      limit: rawLimit = '12'
    } = query;

    let dbQuery = db
      .from('roommate_profiles')
      .select('*')
      .eq('is_active', true)
      .eq('is_hidden', false)
      .order('updated_at', { ascending: false });

    if (viewerId) {
      dbQuery = dbQuery.neq('user_id', viewerId);
    }
    if (city && city !== 'Tất cả') dbQuery = dbQuery.ilike('preferred_city', `%${city.trim()}%`);
    if (district && district !== 'Tất cả') dbQuery = dbQuery.ilike('preferred_district', `%${district.trim()}%`);
    if (gender && gender !== 'all' && PREFERRED_GENDERS.includes(gender)) {
      dbQuery = dbQuery.or(`preferred_gender.eq.${gender},preferred_gender.eq.any`);
    }
    if (search_mode && SEARCH_MODES.includes(search_mode)) {
      dbQuery = dbQuery.eq('search_mode', search_mode);
    }
    if (minBudget !== '' && Number.isFinite(Number(minBudget))) {
      dbQuery = dbQuery.gte('budget_max', Number(minBudget));
    }
    if (maxBudget !== '' && Number.isFinite(Number(maxBudget))) {
      dbQuery = dbQuery.lte('budget_min', Number(maxBudget));
    }

    const { data, error } = await dbQuery;
    if (error) throw httpError('Không thể tải danh sách hồ sơ tìm bạn.', 500);

    let myProfile = null;
    if (viewerId) {
      const { data: mp } = await db
        .from('roommate_profiles')
        .select('*')
        .eq('user_id', viewerId)
        .maybeSingle();
      myProfile = mp || null;
    }

    let enriched = await enrichProfiles(db, data || [], { myProfile, viewerId });

    // In-memory filter for JSONB lifestyle fields and keyword search
    const qLower = String(q || '').trim().toLowerCase();
    if (qLower) {
      enriched = enriched.filter(p =>
        `${p.display_name} ${p.title} ${p.bio} ${p.preferred_city} ${p.preferred_district}`
          .toLowerCase()
          .includes(qLower)
      );
    }
    if (smoking) {
      enriched = enriched.filter(p => p.lifestyle_preferences?.smoking === smoking);
    }
    if (pets) {
      enriched = enriched.filter(p => p.lifestyle_preferences?.pets === pets);
    }
    if (schedule) {
      enriched = enriched.filter(p => p.lifestyle_preferences?.schedule === schedule);
    }

    const p = Math.max(1, parseInt(page, 10) || 1);
    const limit = Math.min(50, Math.max(1, parseInt(rawLimit, 10) || 12));
    const total = enriched.length;
    const paged = enriched.slice((p - 1) * limit, p * limit);

    return {
      items: paged,
      total,
      page: p,
      pages: Math.max(1, Math.ceil(total / limit))
    };
  }

  async function getProfileById(db, profileId, viewerId) {
    if (!isValidUuid(profileId)) throw httpError('Mã hồ sơ không hợp lệ.', 400);
    const { data: row, error } = await db
      .from('roommate_profiles')
      .select('*')
      .eq('id', profileId)
      .maybeSingle();
    if (error || !row) throw httpError('Không tìm thấy hồ sơ.', 404);

    const isOwner = Boolean(viewerId && row.user_id === viewerId);
    if ((row.is_hidden || !row.is_active) && !isOwner) {
      throw httpError('Hồ sơ này đang tạm ẩn.', 404);
    }

    let myProfile = null;
    if (viewerId && !isOwner) {
      const { data: mp } = await db
        .from('roommate_profiles')
        .select('*')
        .eq('user_id', viewerId)
        .maybeSingle();
      myProfile = mp || null;
    }

    const [enriched] = await enrichProfiles(db, [row], { myProfile, viewerId });
    return { profile: enriched, is_owner: isOwner };
  }

  async function getMatches(db, userId) {
    const { data: myProfile, error: mpErr } = await db
      .from('roommate_profiles')
      .select('*')
      .eq('user_id', userId)
      .maybeSingle();

    if (mpErr) throw httpError('Không thể tải hồ sơ của bạn.', 500);
    if (!myProfile) return { has_profile: false, items: [] };

    const { data: candidates, error } = await db
      .from('roommate_profiles')
      .select('*')
      .eq('is_active', true)
      .eq('is_hidden', false)
      .neq('user_id', userId);

    if (error) throw httpError('Không thể tìm hồ sơ phù hợp.', 500);

    const enriched = await enrichProfiles(db, candidates || [], {
      myProfile,
      viewerId: userId
    });

    const ranked = enriched
      .filter(item => item.match?.passed_mandatory)
      .sort((a, b) => (b.match?.score || 0) - (a.match?.score || 0));

    return { has_profile: true, items: ranked };
  }

  // ==================== REQUESTS & CONNECTIONS ====================
  async function sendRequest(db, { senderId, receiverId, message = '' }) {
    if (!isValidUuid(receiverId)) throw httpError('Mã người nhận không hợp lệ.', 400);
    if (senderId === receiverId) {
      throw httpError('Bạn không thể tự gửi lời mời kết nối cho chính mình.', 400);
    }
    if (!requestLimiter.allow(senderId)) {
      throw httpError('Bạn đã gửi lời mời quá nhanh. Vui lòng thử lại sau.', 429);
    }

    const { data: receiver } = await db.from('users').select('id,name').eq('id', receiverId).maybeSingle();
    if (!receiver) throw httpError('Người dùng không tồn tại.', 404);

    // Check existing connection
    const [u1, u2] = orderPair(senderId, receiverId);
    const { data: conn } = await db
      .from('roommate_connections')
      .select('id')
      .eq('user_one_id', u1)
      .eq('user_two_id', u2)
      .maybeSingle();
    if (conn) throw httpError('Hai bạn đã kết nối với nhau rồi.', 409);

    // Check duplicate pending request in either direction
    const { data: existingReq } = await db
      .from('roommate_requests')
      .select('id,sender_id')
      .or(
        `and(sender_id.eq.${senderId},receiver_id.eq.${receiverId}),and(sender_id.eq.${receiverId},receiver_id.eq.${senderId})`
      )
      .eq('status', 'pending')
      .maybeSingle();
    if (existingReq) {
      throw httpError(
        existingReq.sender_id === senderId
          ? 'Bạn đã gửi lời mời kết nối cho người này.'
          : 'Người này đã gửi lời mời cho bạn. Hãy vào mục Lời mời để chấp nhận.',
        409
      );
    }

    const { data: created, error } = await db
      .from('roommate_requests')
      .insert({
        sender_id: senderId,
        receiver_id: receiverId,
        status: 'pending',
        message: cleanText(message, 1000)
      })
      .select('*')
      .single();

    if (error) {
      if (error.code === '23505') throw httpError('Lời mời kết nối đã tồn tại.', 409);
      throw httpError('Không thể gửi lời mời kết nối.', 500);
    }

    const { data: sender } = await db.from('users').select('name').eq('id', senderId).maybeSingle();
    return {
      request: { ...created, sender_name: sender?.name || 'Thành viên RoomMate', receiver_name: receiver.name }
    };
  }

  async function listRequests(db, userId, direction = 'received') {
    const col = direction === 'sent' ? 'sender_id' : 'receiver_id';
    const { data, error } = await db
      .from('roommate_requests')
      .select('*')
      .eq(col, userId)
      .order('created_at', { ascending: false });

    if (error) throw httpError('Không thể tải danh sách lời mời.', 500);
    if (!data?.length) return [];

    const ids = [...new Set(data.flatMap(r => [r.sender_id, r.receiver_id]))];
    const [{ data: users }, { data: profiles }] = await Promise.all([
      db.from('users').select('id,name').in('id', ids),
      db.from('roommate_profiles').select('id,user_id,preferred_city,preferred_district,budget_min,budget_max').in('user_id', ids)
    ]);
    const userMap = new Map((users || []).map(u => [u.id, u.name]));
    const profMap = new Map((profiles || []).map(p => [p.user_id, p]));

    return data.map(r => {
      const otherId = direction === 'sent' ? r.receiver_id : r.sender_id;
      const otherProf = profMap.get(otherId);
      return {
        ...r,
        partner_id: otherId,
        partner_name: userMap.get(otherId) || 'Thành viên RoomMate',
        partner_profile_id: otherProf?.id || null,
        partner_area: otherProf
          ? [otherProf.preferred_district, otherProf.preferred_city].filter(Boolean).join(', ')
          : '',
        partner_budget_min: otherProf ? Number(otherProf.budget_min || 0) : 0,
        partner_budget_max: otherProf ? Number(otherProf.budget_max || 0) : 0
      };
    });
  }

  async function acceptRequest(db, { requestId, userId }) {
    if (!isValidUuid(requestId)) throw httpError('Mã lời mời không hợp lệ.', 400);
    const { data: reqRow } = await db
      .from('roommate_requests')
      .select('*')
      .eq('id', requestId)
      .maybeSingle();

    if (!reqRow) throw httpError('Không tìm thấy lời mời.', 404);
    if (reqRow.receiver_id !== userId) {
      throw httpError('Bạn không có quyền chấp nhận lời mời này.', 403);
    }
    if (reqRow.status !== 'pending') {
      throw httpError('Lời mời này không còn ở trạng thái chờ.', 400);
    }

    // Create/fetch private chat conversation automatically via existing chatService
    let conversationId = null;
    try {
      const convRes = await getOrCreateConversation(db, reqRow.sender_id, reqRow.receiver_id);
      conversationId = convRes?.conversation?.id || null;
    } catch {
      // Non-fatal if chat migration wasn't run yet
    }

    const [u1, u2] = orderPair(reqRow.sender_id, reqRow.receiver_id);
    const { data: connection, error: connErr } = await db
      .from('roommate_connections')
      .upsert(
        {
          user_one_id: u1,
          user_two_id: u2,
          conversation_id: conversationId
        },
        { onConflict: 'user_one_id,user_two_id' }
      )
      .select('*')
      .single();

    if (connErr) throw httpError('Không thể tạo kết nối.', 500);

    await db
      .from('roommate_requests')
      .update({ status: 'accepted' })
      .eq('id', requestId);

    const { data: accepter } = await db.from('users').select('name').eq('id', userId).maybeSingle();
    return {
      connection,
      sender_id: reqRow.sender_id,
      accepter_name: accepter?.name || 'Thành viên RoomMate',
      conversation_id: conversationId
    };
  }

  async function rejectRequest(db, { requestId, userId }) {
    if (!isValidUuid(requestId)) throw httpError('Mã lời mời không hợp lệ.', 400);
    const { data: reqRow } = await db
      .from('roommate_requests')
      .select('*')
      .eq('id', requestId)
      .maybeSingle();

    if (!reqRow) throw httpError('Không tìm thấy lời mời.', 404);
    if (reqRow.receiver_id !== userId) {
      throw httpError('Bạn không có quyền từ chối lời mời này.', 403);
    }
    if (reqRow.status !== 'pending') {
      throw httpError('Lời mời này không còn ở trạng thái chờ.', 400);
    }

    await db.from('roommate_requests').update({ status: 'rejected' }).eq('id', requestId);
    const { data: rejecter } = await db.from('users').select('name').eq('id', userId).maybeSingle();
    return { ok: true, sender_id: reqRow.sender_id, rejecter_name: rejecter?.name || 'Thành viên RoomMate' };
  }

  async function cancelRequest(db, { requestId, userId }) {
    if (!isValidUuid(requestId)) throw httpError('Mã lời mời không hợp lệ.', 400);
    const { data: reqRow } = await db
      .from('roommate_requests')
      .select('*')
      .eq('id', requestId)
      .maybeSingle();

    if (!reqRow) throw httpError('Không tìm thấy lời mời.', 404);
    if (reqRow.sender_id !== userId) {
      throw httpError('Bạn chỉ có thể hủy lời mời do chính mình gửi.', 403);
    }
    if (reqRow.status !== 'pending') {
      throw httpError('Lời mời này không còn ở trạng thái chờ.', 400);
    }

    await db.from('roommate_requests').update({ status: 'cancelled' }).eq('id', requestId);
    return { ok: true };
  }

  async function listConnections(db, userId) {
    const { data, error } = await db
      .from('roommate_connections')
      .select('*')
      .or(`user_one_id.eq.${userId},user_two_id.eq.${userId}`)
      .order('created_at', { ascending: false });

    if (error) throw httpError('Không thể tải danh sách kết nối.', 500);
    if (!data?.length) return [];

    const partnerIds = data.map(c => (c.user_one_id === userId ? c.user_two_id : c.user_one_id));
    const [{ data: users }, { data: profiles }] = await Promise.all([
      db.from('users').select('id,name').in('id', partnerIds),
      db
        .from('roommate_profiles')
        .select('id,user_id,title,preferred_city,preferred_district,budget_min,budget_max,search_mode')
        .in('user_id', partnerIds)
    ]);

    const userMap = new Map((users || []).map(u => [u.id, u.name]));
    const profMap = new Map((profiles || []).map(p => [p.user_id, p]));

    return data.map(c => {
      const partnerId = c.user_one_id === userId ? c.user_two_id : c.user_one_id;
      const prof = profMap.get(partnerId);
      return {
        id: c.id,
        partner_id: partnerId,
        partner_name: userMap.get(partnerId) || 'Thành viên RoomMate',
        partner_profile_id: prof?.id || null,
        partner_area: prof
          ? [prof.preferred_district, prof.preferred_city].filter(Boolean).join(', ')
          : '',
        partner_budget_min: prof ? Number(prof.budget_min || 0) : 0,
        partner_budget_max: prof ? Number(prof.budget_max || 0) : 0,
        conversation_id: c.conversation_id || null,
        created_at: c.created_at
      };
    });
  }

  async function removeConnection(db, { connectionId, userId }) {
    if (!isValidUuid(connectionId)) throw httpError('Mã kết nối không hợp lệ.', 400);
    const { data: conn } = await db
      .from('roommate_connections')
      .select('*')
      .eq('id', connectionId)
      .maybeSingle();

    if (!conn) throw httpError('Không tìm thấy kết nối.', 404);
    if (conn.user_one_id !== userId && conn.user_two_id !== userId) {
      throw httpError('Bạn không có quyền hủy kết nối này.', 403);
    }

    await db.from('roommate_connections').delete().eq('id', connectionId);
    return { ok: true };
  }

  // ==================== SHARED ROOM GROUPS ====================
  async function assertGroupMember(db, groupId, userId, { requireAccepted = true } = {}) {
    if (!isValidUuid(groupId)) throw httpError('Mã nhóm không hợp lệ.', 400);
    const { data: group } = await db
      .from('roommate_groups')
      .select('*')
      .eq('id', groupId)
      .maybeSingle();
    if (!group) throw httpError('Nhóm tìm phòng không tồn tại.', 404);

    const { data: member } = await db
      .from('roommate_group_members')
      .select('*')
      .eq('group_id', groupId)
      .eq('user_id', userId)
      .maybeSingle();

    if (!member || (requireAccepted && member.status !== 'accepted')) {
      throw httpError('Bạn không phải thành viên của nhóm này.', 403);
    }

    return { group, member };
  }

  async function createGroup(db, userId, raw = {}) {
    const name = cleanText(raw.name || '', 120);
    if (name.length < 2) throw httpError('Tên nhóm cần ít nhất 2 ký tự.', 400);

    const totalBudget = Math.max(0, Math.round(Number(raw.total_budget || 0) || 0));
    const preferredCity = cleanText(raw.preferred_city || '', 120);
    const preferredDistrict = cleanText(raw.preferred_district || '', 120);
    const targetOccupants = Math.min(12, Math.max(2, parseInt(raw.target_occupants, 10) || 2));

    const { data: group, error } = await db
      .from('roommate_groups')
      .insert({
        name,
        created_by: userId,
        total_budget: totalBudget,
        preferred_city: preferredCity,
        preferred_district: preferredDistrict,
        target_occupants: targetOccupants,
        status: 'active'
      })
      .select('*')
      .single();

    if (error) throw httpError('Không thể tạo nhóm tìm phòng.', 500);

    await db.from('roommate_group_members').insert({
      group_id: group.id,
      user_id: userId,
      role: 'owner',
      status: 'accepted'
    });

    // Optional immediate invite of connected partner(s)
    const invitedIds = [];
    if (Array.isArray(raw.member_ids)) {
      for (const mid of raw.member_ids) {
        if (isValidUuid(mid) && mid !== userId) {
          const [u1, u2] = orderPair(userId, mid);
          const { data: conn } = await db
            .from('roommate_connections')
            .select('id')
            .eq('user_one_id', u1)
            .eq('user_two_id', u2)
            .maybeSingle();
          if (conn) {
            await db
              .from('roommate_group_members')
              .upsert(
                { group_id: group.id, user_id: mid, role: 'member', status: 'invited' },
                { onConflict: 'group_id,user_id' }
              );
            invitedIds.push(mid);
          }
        }
      }
    }

    return { group, invited_ids: invitedIds };
  }

  async function listGroups(db, userId) {
    const { data: memberships, error } = await db
      .from('roommate_group_members')
      .select('group_id,role,status')
      .eq('user_id', userId);

    if (error) throw httpError('Không thể tải danh sách nhóm.', 500);
    if (!memberships?.length) return [];

    const groupIds = memberships.map(m => m.group_id);
    const { data: groups } = await db
      .from('roommate_groups')
      .select('*')
      .in('id', groupIds)
      .order('updated_at', { ascending: false });

    const { data: allMembers } = await db
      .from('roommate_group_members')
      .select('group_id,status')
      .in('group_id', groupIds);

    const { data: favs } = await db
      .from('roommate_group_favorites')
      .select('group_id')
      .in('group_id', groupIds);

    const memberCount = new Map();
    for (const m of allMembers || []) {
      if (m.status === 'accepted') memberCount.set(m.group_id, (memberCount.get(m.group_id) || 0) + 1);
    }
    const favCount = new Map();
    for (const f of favs || []) {
      favCount.set(f.group_id, (favCount.get(f.group_id) || 0) + 1);
    }
    const memMap = new Map(memberships.map(m => [m.group_id, m]));

    return (groups || []).map(g => ({
      ...g,
      total_budget: Number(g.total_budget || 0),
      my_role: memMap.get(g.id)?.role || 'member',
      my_status: memMap.get(g.id)?.status || 'invited',
      member_count: memberCount.get(g.id) || 1,
      favorites_count: favCount.get(g.id) || 0
    }));
  }

  async function getGroupDetail(db, groupId, userId) {
    const { group, member } = await assertGroupMember(db, groupId, userId, {
      requireAccepted: false
    });

    const [{ data: members }, { data: favRows }] = await Promise.all([
      db.from('roommate_group_members').select('*').eq('group_id', groupId),
      db.from('roommate_group_favorites').select('*').eq('group_id', groupId).order('created_at', { ascending: false })
    ]);

    const memberUserIds = (members || []).map(m => m.user_id);
    const { data: users } = memberUserIds.length
      ? await db.from('users').select('id,name').in('id', memberUserIds)
      : { data: [] };
    const userMap = new Map((users || []).map(u => [u.id, u.name]));

    let favorites = [];
    if (favRows?.length) {
      const listingIds = favRows.map(f => f.listing_id);
      const { data: listings } = await db
        .from('listings')
        .select(LISTING_SELECT)
        .in('id', listingIds);
      const formatted = formatListingsResponse(listings || [], { viewerId: null });
      const listMap = new Map(formatted.map(l => [l.id, l]));
      favorites = favRows
        .map(f => ({
          id: f.id,
          listing_id: f.listing_id,
          added_by: f.added_by,
          created_at: f.created_at,
          listing: listMap.get(f.listing_id) || null
        }))
        .filter(f => f.listing);
    }

    return {
      group: { ...group, total_budget: Number(group.total_budget || 0) },
      my_role: member.role,
      my_status: member.status,
      members: (members || []).map(m => ({
        ...m,
        display_name: userMap.get(m.user_id) || 'Thành viên RoomMate'
      })),
      favorites
    };
  }

  async function updateGroup(db, groupId, userId, raw = {}) {
    await assertGroupMember(db, groupId, userId, { requireAccepted: true });
    const updates = {};
    if (raw.name !== undefined) {
      const name = cleanText(raw.name, 120);
      if (name.length < 2) throw httpError('Tên nhóm cần ít nhất 2 ký tự.', 400);
      updates.name = name;
    }
    if (raw.total_budget !== undefined) {
      updates.total_budget = Math.max(0, Math.round(Number(raw.total_budget) || 0));
    }
    if (raw.preferred_city !== undefined) updates.preferred_city = cleanText(raw.preferred_city, 120);
    if (raw.preferred_district !== undefined) updates.preferred_district = cleanText(raw.preferred_district, 120);
    if (raw.target_occupants !== undefined) {
      updates.target_occupants = Math.min(12, Math.max(2, parseInt(raw.target_occupants, 10) || 2));
    }
    if (raw.status === 'active' || raw.status === 'closed') updates.status = raw.status;

    const { data: updated, error } = await db
      .from('roommate_groups')
      .update(updates)
      .eq('id', groupId)
      .select('*')
      .single();
    if (error) throw httpError('Không thể cập nhật nhóm.', 500);
    return { ...updated, total_budget: Number(updated.total_budget || 0) };
  }

  async function inviteToGroup(db, { groupId, inviterId, targetUserId }) {
    const { group } = await assertGroupMember(db, groupId, inviterId, { requireAccepted: true });
    if (!isValidUuid(targetUserId) || targetUserId === inviterId) {
      throw httpError('Người được mời không hợp lệ.', 400);
    }

    // Only allow inviting connected users
    const [u1, u2] = orderPair(inviterId, targetUserId);
    const { data: conn } = await db
      .from('roommate_connections')
      .select('id')
      .eq('user_one_id', u1)
      .eq('user_two_id', u2)
      .maybeSingle();
    if (!conn) {
      throw httpError('Bạn chỉ có thể mời người đã kết nối với mình vào nhóm.', 403);
    }

    const { error } = await db
      .from('roommate_group_members')
      .upsert(
        { group_id: groupId, user_id: targetUserId, role: 'member', status: 'invited' },
        { onConflict: 'group_id,user_id' }
      );
    if (error) throw httpError('Không thể gửi lời mời vào nhóm.', 500);

    return { ok: true, group_name: group.name };
  }

  async function acceptGroupInvite(db, { groupId, userId, targetUserId }) {
    if (userId !== targetUserId) {
      throw httpError('Bạn chỉ có thể tự chấp nhận lời mời dành cho mình.', 403);
    }
    const { data: membership } = await db
      .from('roommate_group_members')
      .select('*')
      .eq('group_id', groupId)
      .eq('user_id', userId)
      .maybeSingle();
    if (!membership) throw httpError('Bạn không có lời mời tham gia nhóm này.', 404);

    await db
      .from('roommate_group_members')
      .update({ status: 'accepted', joined_at: new Date().toISOString() })
      .eq('id', membership.id);

    const { data: allAccepted } = await db
      .from('roommate_group_members')
      .select('user_id')
      .eq('group_id', groupId)
      .eq('status', 'accepted');

    return {
      ok: true,
      notify_user_ids: (allAccepted || []).map(m => m.user_id).filter(id => id !== userId)
    };
  }

  async function removeGroupMember(db, { groupId, actorId, targetUserId }) {
    const { member: actor } = await assertGroupMember(db, groupId, actorId, {
      requireAccepted: false
    });
    if (actorId !== targetUserId && actor.role !== 'owner') {
      throw httpError('Chỉ trưởng nhóm mới có thể xóa thành viên khác.', 403);
    }

    const { error } = await db
      .from('roommate_group_members')
      .delete()
      .eq('group_id', groupId)
      .eq('user_id', targetUserId);
    if (error) throw httpError('Không thể xóa thành viên khỏi nhóm.', 500);
    return { ok: true };
  }

  async function getGroupRecommendedListings(db, groupId, userId) {
    const { group } = await assertGroupMember(db, groupId, userId, { requireAccepted: true });

    let query = db
      .from('listings')
      .select(LISTING_SELECT)
      .eq('status', 'ACTIVE')
      .order('created_at', { ascending: false })
      .limit(24);

    if (Number(group.total_budget) > 0) {
      query = query.lte('price', Number(group.total_budget));
    }
    if (group.preferred_city) {
      query = query.or(
        `province.ilike.%${group.preferred_city}%,city.ilike.%${group.preferred_city}%`
      );
    }
    if (group.preferred_district) {
      query = query.ilike('district', `%${group.preferred_district}%`);
    }
    if (group.target_occupants > 1) {
      query = query.gte('max_occupants', group.target_occupants);
    }

    const { data, error } = await query;
    if (error) throw httpError('Không thể tải phòng gợi ý cho nhóm.', 500);

    return formatListingsResponse(data || [], { viewerId: null });
  }

  async function addGroupFavorite(db, { groupId, userId, listingId }) {
    const { group } = await assertGroupMember(db, groupId, userId, { requireAccepted: true });
    if (!isValidUuid(listingId)) throw httpError('Mã phòng không hợp lệ.', 400);

    const { data: listing } = await db
      .from('listings')
      .select('id,title,status')
      .eq('id', listingId)
      .maybeSingle();
    if (!listing || listing.status !== 'ACTIVE') {
      throw httpError('Tin đăng không khả dụng.', 404);
    }

    const { error } = await db
      .from('roommate_group_favorites')
      .upsert(
        { group_id: groupId, listing_id: listingId, added_by: userId },
        { onConflict: 'group_id,listing_id' }
      );
    if (error) throw httpError('Không thể lưu phòng vào nhóm.', 500);

    const { data: members } = await db
      .from('roommate_group_members')
      .select('user_id')
      .eq('group_id', groupId)
      .eq('status', 'accepted');

    return {
      ok: true,
      group_name: group.name,
      listing_title: listing.title,
      notify_user_ids: (members || []).map(m => m.user_id).filter(id => id !== userId)
    };
  }

  async function removeGroupFavorite(db, { groupId, userId, listingId }) {
    await assertGroupMember(db, groupId, userId, { requireAccepted: true });
    const { error } = await db
      .from('roommate_group_favorites')
      .delete()
      .eq('group_id', groupId)
      .eq('listing_id', listingId);
    if (error) throw httpError('Không thể bỏ lưu phòng khỏi nhóm.', 500);
    return { ok: true };
  }

  return {
    getMyProfile,
    createOrUpsertProfile,
    updateProfile,
    updateProfileStatus,
    deleteProfile,
    discoverProfiles,
    getProfileById,
    getMatches,
    sendRequest,
    listRequests,
    acceptRequest,
    rejectRequest,
    cancelRequest,
    listConnections,
    removeConnection,
    createGroup,
    listGroups,
    getGroupDetail,
    updateGroup,
    inviteToGroup,
    acceptGroupInvite,
    removeGroupMember,
    getGroupRecommendedListings,
    addGroupFavorite,
    removeGroupFavorite
  };
}
