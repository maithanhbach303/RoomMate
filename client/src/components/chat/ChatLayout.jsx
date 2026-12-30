import React from 'react';

/**
 * Responsive split-pane chat container:
 * - Desktop (md+): sidebar + active chat side by side
 * - Mobile (<md): shows either list OR active chat window
 */
export default function ChatLayout({ showChatOnMobile = false, sidebar, main }) {
  return (
    <div className="grid h-[calc(100vh-210px)] min-h-[520px] max-h-[760px] overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-sm md:grid-cols-[320px_1fr]">
      <div className={`${showChatOnMobile ? 'hidden md:block' : 'block'} h-full min-h-0`}>
        {sidebar}
      </div>
      <div className={`${showChatOnMobile ? 'flex' : 'hidden md:flex'} h-full min-h-0 min-w-0 flex-col`}>
        {main}
      </div>
    </div>
  );
}
