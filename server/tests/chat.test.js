import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import http from 'node:http';
import jwt from 'jsonwebtoken';
import { io as createClient } from 'socket.io-client';
import { attachSocketServer } from '../src/chat/socketServer.js';
import {
  assertMembership,
  getConversationMessages,
  getOrCreateConversation,
  markMessagesRead,
  persistMessage,
  sortUserPair,
  validateMessageBody
} from '../src/chat/chatService.js';
import { createPresenceTracker, createRateLimiter } from '../src/chat/presence.js';

const JWT_SECRET = 'test-roommate-jwt-secret-key-at-least-32-chars';
const USER_A = '11111111-1111-4111-8111-111111111111';
const USER_B = '22222222-2222-4222-8222-222222222222';
const USER_C = '33333333-3333-4333-8333-333333333333';

function signToken(id) {
  return jwt.sign({ id, email: `${id}@example.com` }, JWT_SECRET, { expiresIn: '1h' });
}

/**
 * Minimal in-memory Supabase query builder mock for testing real Socket.IO + chatService flows.
 */
function createMockDb() {
  const users = new Map([
    [USER_A, { id: USER_A, name: 'An' }],
    [USER_B, { id: USER_B, name: 'Bình' }],
    [USER_C, { id: USER_C, name: 'Cường' }]
  ]);
  const conversations = [];
  const participants = [];
  const messages = [];

  function tableRows(name) {
    if (name === 'users') return [...users.values()];
    if (name === 'conversations') return conversations;
    if (name === 'conversation_participants') return participants;
    if (name === 'messages') return messages;
    return [];
  }

  function applyOrFilter(row, expr) {
    const parts = expr.split(',');
    return parts.some(part => {
      const [col, op, val] = part.split('.');
      if (op === 'eq') return String(row[col]) === String(val);
      return false;
    });
  }

  function buildQuery(table) {
    const filters = [];
    let orderSpec = [];
    let limitCount = null;
    let action = 'select';
    let payload = null;

    const execute = () => {
      const store = tableRows(table);
      const matched = store.filter(row => filters.every(fn => fn(row)));

      if (action === 'insert') {
        const items = Array.isArray(payload) ? payload : [payload];
        const inserted = items.map(item => {
          const row = {
            id: item.id || crypto.randomUUID(),
            created_at: item.created_at || new Date().toISOString(),
            updated_at: item.updated_at || new Date().toISOString(),
            ...item
          };
          store.push(row);
          return row;
        });
        return { data: inserted, error: null };
      }

      if (action === 'upsert') {
        const items = Array.isArray(payload) ? payload : [payload];
        for (const item of items) {
          const existing = store.find(
            r =>
              r.conversation_id === item.conversation_id &&
              r.user_id === item.user_id
          );
          if (existing) Object.assign(existing, item);
          else store.push({ ...item });
        }
        return { data: items, error: null };
      }

      if (action === 'update') {
        for (const row of matched) {
          Object.assign(row, payload);
        }
        return { data: matched, error: null };
      }

      let out = [...matched];
      for (const { col, asc } of orderSpec) {
        out.sort((a, b) => {
          const va = a[col] || '';
          const vb = b[col] || '';
          if (va === vb) return 0;
          return asc ? (va < vb ? -1 : 1) : va > vb ? -1 : 1;
        });
      }
      if (limitCount !== null) out = out.slice(0, limitCount);
      return { data: out, error: null };
    };

    const q = {
      select() {
        return q;
      },
      insert(val) {
        action = 'insert';
        payload = val;
        return q;
      },
      upsert(val) {
        action = 'upsert';
        payload = val;
        return q;
      },
      update(val) {
        action = 'update';
        payload = val;
        return q;
      },
      eq(col, val) {
        filters.push(row => String(row[col]) === String(val));
        return q;
      },
      neq(col, val) {
        filters.push(row => String(row[col]) !== String(val));
        return q;
      },
      lt(col, val) {
        filters.push(row => String(row[col]) < String(val));
        return q;
      },
      in(col, vals) {
        const s = new Set(vals.map(String));
        filters.push(row => s.has(String(row[col])));
        return q;
      },
      or(expr) {
        filters.push(row => applyOrFilter(row, expr));
        return q;
      },
      order(col, opts = {}) {
        orderSpec.push({ col, asc: opts.ascending !== false });
        return q;
      },
      limit(n) {
        limitCount = n;
        return q;
      },
      async maybeSingle() {
        const { data, error } = execute();
        return { data: data[0] || null, error };
      },
      async single() {
        const { data, error } = execute();
        return { data: data[0] || null, error: data[0] ? error : { message: 'Not found' } };
      },
      then(resolve, reject) {
        return Promise.resolve(execute()).then(resolve, reject);
      }
    };
    return q;
  }

  return {
    users,
    conversations,
    participants,
    messages,
    from: table => buildQuery(table),
    async rpc(name, args) {
      if (name === 'get_or_create_conversation') {
        const [a, b] = sortUserPair(args.user_one, args.user_two);
        let conv = conversations.find(c => c.user_a_id === a && c.user_b_id === b);
        if (!conv) {
          conv = {
            id: crypto.randomUUID(),
            user_a_id: a,
            user_b_id: b,
            last_message_id: null,
            last_message_body: '',
            last_message_sender_id: null,
            last_message_at: null,
            created_at: new Date().toISOString(),
            updated_at: new Date().toISOString()
          };
          conversations.push(conv);
          participants.push(
            { conversation_id: conv.id, user_id: a },
            { conversation_id: conv.id, user_id: b }
          );
        }
        return { data: conv, error: null };
      }
      return { data: null, error: { message: 'Unknown RPC' } };
    }
  };
}

function waitForEvent(socket, event, timeoutMs = 3000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(`Timed out waiting for socket event "${event}"`));
    }, timeoutMs);
    socket.once(event, payload => {
      clearTimeout(timer);
      resolve(payload);
    });
  });
}

function emitWithAck(socket, event, payload) {
  return new Promise(resolve => {
    socket.emit(event, payload, ack => resolve(ack));
  });
}

async function startTestServer(db) {
  const server = http.createServer();
  const ctx = attachSocketServer(server, {
    db,
    jwtSecret: JWT_SECRET,
    clientOrigins: ['http://localhost:5173']
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const url = `http://127.0.0.1:${port}`;
  return {
    url,
    ...ctx,
    close: async () => {
      ctx.io.close();
      await new Promise(resolve => server.close(resolve));
    }
  };
}

function connectSocket(url, token) {
  return createClient(url, {
    auth: token ? { token } : undefined,
    transports: ['websocket'],
    reconnection: false,
    forceNew: true
  });
}

test('unit: validateMessageBody, presence multi-tab tracking, and rate limiting', () => {
  assert.equal(validateMessageBody('  Xin chào  ').body, 'Xin chào');
  assert.equal(validateMessageBody('   ').ok, false);
  assert.equal(validateMessageBody('a'.repeat(2001)).ok, false);

  const presence = createPresenceTracker();
  assert.equal(presence.connect(USER_A, 'sock-1'), true); // went online
  assert.equal(presence.connect(USER_A, 'sock-2'), false); // already online (2nd tab)
  assert.equal(presence.disconnect(USER_A, 'sock-1'), false); // still online via tab 2
  assert.equal(presence.isOnline(USER_A), true);
  assert.equal(presence.disconnect(USER_A, 'sock-2'), true); // went offline
  assert.equal(presence.isOnline(USER_A), false);

  const limiter = createRateLimiter({ maxEvents: 2, windowMs: 1000 });
  assert.equal(limiter.allow(USER_A), true);
  assert.equal(limiter.allow(USER_A), true);
  assert.equal(limiter.allow(USER_A), false);
});

test('unit: chatService prevents duplicate conversations, enforces membership, and supports idempotent sends', async () => {
  const db = createMockDb();
  const c1 = await getOrCreateConversation(db, USER_A, USER_B);
  const c2 = await getOrCreateConversation(db, USER_B, USER_A);
  assert.equal(c1.conversation.id, c2.conversation.id);
  assert.equal(db.conversations.length, 1);

  await assert.rejects(
    () => assertMembership(db, c1.conversation.id, USER_C),
    err => err.status === 403
  );

  const m1 = await persistMessage(db, {
    senderId: USER_A,
    conversationId: c1.conversation.id,
    body: 'Chào bạn!',
    clientTempId: 'temp-1'
  });
  const m1Dup = await persistMessage(db, {
    senderId: USER_A,
    conversationId: c1.conversation.id,
    body: 'Chào bạn!',
    clientTempId: 'temp-1'
  });
  assert.equal(m1Dup.duplicate, true);
  assert.equal(m1.message.id, m1Dup.message.id);
  assert.equal(db.messages.length, 1);

  await assert.rejects(
    () => getConversationMessages(db, c1.conversation.id, USER_C),
    err => err.status === 403
  );

  const readRes = await markMessagesRead(db, {
    conversationId: c1.conversation.id,
    readerId: USER_B
  });
  assert.deepEqual(readRes.messageIds, [m1.message.id]);
  assert.equal(db.messages[0].status, 'READ');
});

test('integration: Socket.IO auth, membership, messaging, delivery/read receipts, typing, presence & reconnect', async () => {
  const db = createMockDb();
  const { conversation } = await getOrCreateConversation(db, USER_A, USER_B);
  const srv = await startTestServer(db);
  const clients = [];

  try {
    // 1. Missing token rejected
    const unauthClient = connectSocket(srv.url, null);
    clients.push(unauthClient);
    const missingErr = await waitForEvent(unauthClient, 'connect_error');
    assert.equal(missingErr.message, 'AUTH_REQUIRED');

    // 2. Invalid token rejected
    const badClient = connectSocket(srv.url, 'not.a.valid.jwt');
    clients.push(badClient);
    const badErr = await waitForEvent(badClient, 'connect_error');
    assert.equal(badErr.message, 'AUTH_EXPIRED');

    // 3. Valid users A, B, C connect
    const sockA = connectSocket(srv.url, signToken(USER_A));
    const sockB = connectSocket(srv.url, signToken(USER_B));
    const sockC = connectSocket(srv.url, signToken(USER_C));
    clients.push(sockA, sockB, sockC);
    await Promise.all([
      waitForEvent(sockA, 'connect'),
      waitForEvent(sockB, 'connect'),
      waitForEvent(sockC, 'connect')
    ]);

    // 4. Membership authorization: C cannot join A-B conversation or send into it
    const joinC = await emitWithAck(sockC, 'conversation:join', {
      conversation_id: conversation.id
    });
    assert.equal(joinC.ok, false);

    const sendC = await emitWithAck(sockC, 'message:send', {
      conversation_id: conversation.id,
      body: 'Intruder message'
    });
    assert.equal(sendC.ok, false);

    // 5. A and B join their private conversation
    assert.equal(
      (await emitWithAck(sockA, 'conversation:join', { conversation_id: conversation.id })).ok,
      true
    );
    assert.equal(
      (await emitWithAck(sockB, 'conversation:join', { conversation_id: conversation.id })).ok,
      true
    );

    // 6. Typing indicator delivered only to B (not C)
    let cReceivedTyping = false;
    sockC.on('typing:update', () => {
      cReceivedTyping = true;
    });
    const typingPromise = waitForEvent(sockB, 'typing:update');
    sockA.emit('typing:start', { conversation_id: conversation.id });
    const typingEvt = await typingPromise;
    assert.equal(typingEvt.is_typing, true);
    assert.equal(typingEvt.user_id, USER_A);

    // 7. A sends message (spoofing sender_id must be ignored; B online => DELIVERED, NOT READ)
    let cReceivedMessage = false;
    sockC.on('message:new', () => {
      cReceivedMessage = true;
    });
    const newMsgPromise = waitForEvent(sockB, 'message:new');
    const sendAck = await emitWithAck(sockA, 'message:send', {
      conversation_id: conversation.id,
      sender_id: USER_B, // spoof attempt
      body: 'Phòng còn trống không ạ?',
      client_temp_id: 'tmp-abc'
    });
    assert.equal(sendAck.ok, true);
    assert.equal(sendAck.message.sender_id, USER_A);
    assert.equal(sendAck.message.status, 'DELIVERED');
    assert.equal(sendAck.message.read_at || null, null);

    const recvPayload = await newMsgPromise;
    assert.equal(recvPayload.message.body, 'Phòng còn trống không ạ?');
    assert.equal(cReceivedTyping, false);
    assert.equal(cReceivedMessage, false);

    // 8. B explicitly marks message as READ -> A gets message:read receipt
    const readReceiptPromise = waitForEvent(sockA, 'message:read');
    const readAck = await emitWithAck(sockB, 'message:read', {
      conversation_id: conversation.id
    });
    assert.equal(readAck.ok, true);
    const readEvt = await readReceiptPromise;
    assert.deepEqual(readEvt.message_ids, [sendAck.message.id]);
    assert.equal(readEvt.reader_id, USER_B);

    // 9. Multi-tab presence: A opens second tab, closes first tab -> B does NOT receive offline
    const sockA2 = connectSocket(srv.url, signToken(USER_A));
    clients.push(sockA2);
    await waitForEvent(sockA2, 'connect');

    let offlineEvents = 0;
    sockB.on('presence:update', evt => {
      if (evt.user_id === USER_A && evt.online === false) offlineEvents += 1;
    });
    sockA.disconnect();
    await new Promise(r => setTimeout(r, 80));
    assert.equal(offlineEvents, 0);

    const offlinePromise = waitForEvent(sockB, 'presence:update');
    sockA2.disconnect();
    const offlineEvt = await offlinePromise;
    assert.equal(offlineEvt.user_id, USER_A);
    assert.equal(offlineEvt.online, false);

    // 10. Reconnect delivery sync: B sends while A is offline (status = SENT), then A reconnects -> DELIVERED
    const offlineSendAck = await emitWithAck(sockB, 'message:send', {
      conversation_id: conversation.id,
      body: 'Dạ phòng vẫn còn trống nhé!'
    });
    assert.equal(offlineSendAck.ok, true);
    assert.equal(offlineSendAck.message.status, 'SENT');

    const deliveredPromise = waitForEvent(sockB, 'message:delivered');
    const sockAReconnect = connectSocket(srv.url, signToken(USER_A));
    clients.push(sockAReconnect);
    await waitForEvent(sockAReconnect, 'connect');
    const deliveredEvt = await deliveredPromise;
    assert.deepEqual(deliveredEvt.message_ids, [offlineSendAck.message.id]);
  } finally {
    for (const c of clients) {
      if (c.connected) c.disconnect();
    }
    await srv.close();
  }
});
