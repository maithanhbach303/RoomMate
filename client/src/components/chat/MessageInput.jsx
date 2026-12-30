import React, { useEffect, useRef, useState } from 'react';
import { Send } from 'lucide-react';

export default function MessageInput({
  disabled = false,
  placeholder = 'Nhập tin nhắn... (Enter để gửi, Shift+Enter xuống dòng)',
  onSend,
  onTyping
}) {
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const stopTypingTimer = useRef(null);
  const isTypingRef = useRef(false);

  const stopTypingNow = () => {
    if (stopTypingTimer.current) {
      clearTimeout(stopTypingTimer.current);
      stopTypingTimer.current = null;
    }
    if (isTypingRef.current) {
      isTypingRef.current = false;
      onTyping?.(false);
    }
  };

  useEffect(() => () => stopTypingNow(), []);

  function handleChange(e) {
    const val = e.target.value;
    setText(val);

    if (disabled) return;
    if (val.trim()) {
      if (!isTypingRef.current) {
        isTypingRef.current = true;
        onTyping?.(true);
      }
      if (stopTypingTimer.current) clearTimeout(stopTypingTimer.current);
      stopTypingTimer.current = setTimeout(() => {
        isTypingRef.current = false;
        onTyping?.(false);
      }, 2000);
    } else {
      stopTypingNow();
    }
  }

  async function submit() {
    const body = text.trim();
    if (!body || disabled || sending) return;
    stopTypingNow();
    setText('');
    setSending(true);
    try {
      await onSend?.(body);
    } finally {
      setSending(false);
    }
  }

  function handleKeyDown(e) {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      submit();
    }
  }

  return (
    <form
      onSubmit={e => {
        e.preventDefault();
        submit();
      }}
      className="flex items-end gap-2 border-t border-slate-100 bg-white p-3 sm:p-3.5"
    >
      <textarea
        rows={1}
        value={text}
        maxLength={2000}
        disabled={disabled}
        onChange={handleChange}
        onKeyDown={handleKeyDown}
        onBlur={stopTypingNow}
        placeholder={disabled ? 'Đang mất kết nối, tạm khóa gửi tin...' : placeholder}
        className="input max-h-32 min-h-[44px] flex-1 resize-none leading-5 disabled:cursor-not-allowed disabled:opacity-60"
      />
      <button
        type="submit"
        disabled={disabled || sending || !text.trim()}
        aria-label="Gửi tin nhắn"
        className="inline-flex h-[44px] w-[48px] shrink-0 items-center justify-center rounded-xl bg-brand-600 text-white transition hover:bg-brand-700 disabled:cursor-not-allowed disabled:opacity-50"
      >
        <Send size={18} />
      </button>
    </form>
  );
}
