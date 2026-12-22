import React, { useEffect, useState } from 'react';
import { Loader2, LogIn, MessageCircle, Send } from 'lucide-react';
import { apiCall } from '../lib/api';

function formatTime(iso) {
  if (!iso) return '';
  try {
    return new Intl.DateTimeFormat('vi-VN', {
      hour: '2-digit',
      minute: '2-digit',
      day: '2-digit',
      month: '2-digit'
    }).format(new Date(iso));
  } catch {
    return '';
  }
}

export default function MessagesPage({ user, onRequireLogin, onNotify }) {
  const [conversations, setConversations] = useState([]);
  const [activePartner, setActivePartner] = useState(null);
  const [messages, setMessages] = useState([]);
  const [text, setText] = useState('');
  const [loadingList, setLoadingList] = useState(true);
  const [loadingThread, setLoadingThread] = useState(false);
  const [sending, setSending] = useState(false);

  useEffect(() => {
    if (!user) return;
    setLoadingList(true);
    apiCall('/messages')
      .then(data => {
        const list = data.conversations || [];
        setConversations(list);
        if (list.length > 0 && !activePartner) {
          setActivePartner(list[0]);
        }
      })
      .catch(err => onNotify?.(err.message || 'Không thể tải danh sách tin nhắn.', 'error'))
      .finally(() => setLoadingList(false));
  }, [user]);

  useEffect(() => {
    if (!user || !activePartner) return;
    setLoadingThread(true);
    apiCall(`/messages/${activePartner.partner_id}`)
      .then(data => setMessages(data.messages || []))
      .catch(() => setMessages([]))
      .finally(() => setLoadingThread(false));
  }, [user, activePartner?.partner_id]);

  async function handleSend(e) {
    e.preventDefault();
    if (!text.trim() || !activePartner) return;
    setSending(true);
    try {
      const body = text.trim();
      const data = await apiCall('/messages', {
        method: 'POST',
        body: JSON.stringify({ receiver_id: activePartner.partner_id, body })
      });
      setMessages(prev => [...prev, data.message]);
      setConversations(prev =>
        prev.map(c =>
          c.partner_id === activePartner.partner_id
            ? { ...c, last_message: body, last_at: data.message.created_at }
            : c
        )
      );
      setText('');
    } catch (err) {
      onNotify?.(err.message || 'Không thể gửi tin nhắn.', 'error');
    } finally {
      setSending(false);
    }
  }

  if (!user) {
    return (
      <section className="mx-auto max-w-xl py-20 text-center">
        <div className="rounded-3xl border border-slate-200 bg-white p-10 shadow-sm">
          <div className="mx-auto grid h-14 w-14 place-items-center rounded-2xl bg-brand-50 text-brand-700">
            <LogIn size={26} />
          </div>
          <h1 className="mt-5 text-2xl font-black text-slate-900">Hộp thư RoomMate</h1>
          <p className="mt-2 text-sm text-slate-500">
            Đăng nhập để trao đổi trực tiếp với người tìm trọ và chủ trọ.
          </p>
          <button
            type="button"
            onClick={onRequireLogin}
            className="mt-6 rounded-xl bg-brand-600 px-6 py-3 text-sm font-bold text-white hover:bg-brand-700"
          >
            Đăng nhập ngay
          </button>
        </div>
      </section>
    );
  }

  return (
    <section className="py-8">
      <div className="mb-5">
        <p className="text-xs font-extrabold uppercase tracking-[0.16em] text-brand-600">
          Liên lạc
        </p>
        <h1 className="mt-1 text-3xl font-black tracking-tight text-slate-900">Tin nhắn</h1>
      </div>

      <div className="grid min-h-[520px] overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-sm md:grid-cols-[300px_1fr]">
        {/* Conversation list */}
        <aside className="border-b border-slate-100 md:border-b-0 md:border-r">
          <div className="border-b border-slate-100 px-4 py-3.5 text-xs font-bold uppercase tracking-wider text-slate-400">
            Hội thoại ({conversations.length})
          </div>
          {loadingList ? (
            <div className="grid place-items-center py-12 text-slate-400">
              <Loader2 className="animate-spin text-brand-600" size={22} />
            </div>
          ) : conversations.length === 0 ? (
            <div className="px-5 py-12 text-center text-sm text-slate-500">
              <MessageCircle className="mx-auto mb-2 text-slate-300" size={28} />
              Chưa có cuộc trò chuyện nào.
            </div>
          ) : (
            <div className="max-h-[460px] divide-y divide-slate-100 overflow-y-auto">
              {conversations.map(conv => {
                const selected = activePartner?.partner_id === conv.partner_id;
                return (
                  <button
                    key={conv.partner_id}
                    type="button"
                    onClick={() => setActivePartner(conv)}
                    className={`flex w-full items-start gap-3 px-4 py-3.5 text-left transition ${
                      selected ? 'bg-brand-50/80' : 'hover:bg-slate-50'
                    }`}
                  >
                    <div className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-brand-600 text-sm font-black text-white">
                      {(conv.partner_name || 'R').slice(0, 1).toUpperCase()}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <p className="truncate text-sm font-bold text-slate-900">
                          {conv.partner_name}
                        </p>
                        <span className="shrink-0 text-[10px] text-slate-400">
                          {formatTime(conv.last_at)}
                        </span>
                      </div>
                      <p className="mt-0.5 truncate text-xs text-slate-500">
                        {conv.last_message}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </aside>

        {/* Active chat pane */}
        <div className="flex flex-col">
          {activePartner ? (
            <>
              <div className="flex items-center gap-3 border-b border-slate-100 px-5 py-3.5">
                <div className="grid h-9 w-9 place-items-center rounded-full bg-emerald-100 text-sm font-bold text-brand-700">
                  {(activePartner.partner_name || 'R').slice(0, 1).toUpperCase()}
                </div>
                <div>
                  <p className="text-sm font-extrabold text-slate-900">
                    {activePartner.partner_name}
                  </p>
                  <p className="text-[11px] text-slate-400">
                    Không chia sẻ mật khẩu hoặc mã OTP qua tin nhắn
                  </p>
                </div>
              </div>

              <div className="flex max-h-[380px] min-h-[280px] flex-1 flex-col gap-2.5 overflow-y-auto bg-slate-50/70 p-4">
                {loadingThread ? (
                  <div className="m-auto">
                    <Loader2 className="animate-spin text-brand-600" size={24} />
                  </div>
                ) : messages.length === 0 ? (
                  <p className="m-auto text-sm text-slate-400">
                    Hãy gửi lời chào để bắt đầu trò chuyện.
                  </p>
                ) : (
                  messages.map(m => {
                    const mine = m.sender_id === user.id;
                    return (
                      <div
                        key={m.id}
                        className={`max-w-[78%] rounded-2xl px-4 py-2.5 text-sm shadow-sm ${
                          mine
                            ? 'ml-auto bg-brand-600 text-white'
                            : 'bg-white text-slate-800'
                        }`}
                      >
                        <p className="whitespace-pre-line">{m.body}</p>
                        <p
                          className={`mt-1 text-[10px] ${
                            mine ? 'text-emerald-100' : 'text-slate-400'
                          }`}
                        >
                          {formatTime(m.created_at)}
                        </p>
                      </div>
                    );
                  })
                )}
              </div>

              <form
                onSubmit={handleSend}
                className="flex gap-2 border-t border-slate-100 bg-white p-3.5"
              >
                <input
                  value={text}
                  onChange={e => setText(e.target.value)}
                  maxLength={2000}
                  placeholder="Nhập tin nhắn..."
                  className="input"
                />
                <button
                  type="submit"
                  disabled={sending || !text.trim()}
                  className="inline-flex shrink-0 items-center justify-center rounded-xl bg-brand-600 px-5 text-white hover:bg-brand-700 disabled:opacity-50"
                >
                  <Send size={18} />
                </button>
              </form>
            </>
          ) : (
            <div className="m-auto px-6 py-16 text-center text-slate-400">
              <MessageCircle size={36} className="mx-auto mb-3 text-slate-300" />
              <p className="text-sm font-semibold">
                Chọn một cuộc trò chuyện để bắt đầu nhắn tin.
              </p>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
