// Telegram simulato: un gruppo con messaggi, messaggio fissato e permessi.
export class FakeTelegram {
  constructor() { Object.assign(this, { chat: -100, title: 'Sfida', msgs: new Map(), pinned: null, next: 1, canPin: true, movedTo: null, fail: 0, log: [], updates: [], priv: new Map() }); }
  // Una persona preme Avvia nella chat privata col bot.
  pressStart(id, code) { this.priv.set(id, new Map()); this.updates.push({ message: { chat: { id, type: 'private' }, text: `/start ${code}` } }); }
  err(code, description, parameters) { return { ok: false, error_code: code, description, parameters }; }
  handle(token, method, raw) {
    const p = { ...raw };
    for (const k of ['entities', 'reply_markup', 'link_preview_options']) if (p[k]) p[k] = JSON.parse(p[k]);
    this.log.push(method);
    if (this.fail > 0) { this.fail--; return this.err(502, 'Bad Gateway'); }
    if (token !== '123456:abcdefghijklmnopqrstuvwxyz') return this.err(401, 'Unauthorized');
    if (method === 'getMe') return { ok: true, result: { username: 'prova_bot' } };
    if (method === 'getUpdates') return { ok: true, result: [
      { my_chat_member: { chat: { id: this.chat, type: 'supergroup', title: this.title }, new_chat_member: { status: 'administrator' } } }, ...this.updates] };
    if (Number(p.chat_id) > 0) {
      const box = this.priv.get(Number(p.chat_id)), n = Number(p.message_id);
      if (!box) return this.err(403, 'Forbidden: bot was blocked by the user');
      if (method === 'sendMessage') { const m = { message_id: this.next++, text: p.text, reply_markup: p.reply_markup }; box.set(m.message_id, m); return { ok: true, result: m }; }
      if (method === 'deleteMessage') return box.delete(n) ? { ok: true, result: true } : this.err(400, 'Bad Request: message to delete not found');
    }
    if (this.movedTo && Number(p.chat_id) === this.chat) return this.err(400, 'Bad Request: group chat was upgraded to a supergroup chat', { migrate_to_chat_id: this.movedTo });
    if (Number(p.chat_id) !== (this.movedTo ?? this.chat)) return this.err(400, 'Bad Request: chat not found');
    const id = Number(p.message_id);
    switch (method) {
      case 'sendMessage': { const m = { message_id: this.next++, text: p.text, entities: p.entities, reply_markup: p.reply_markup }; this.msgs.set(m.message_id, m); return { ok: true, result: m }; }
      case 'pinChatMessage':
        if (!this.canPin) return this.err(400, 'Bad Request: not enough rights to manage pinned messages in the chat');
        this.pinned = id; return { ok: true, result: true };
      case 'editMessageText': {
        const m = this.msgs.get(id);
        if (!m) return this.err(400, 'Bad Request: message to edit not found');
        if (m.text === p.text && JSON.stringify(m.entities) === JSON.stringify(p.entities)) return this.err(400, 'Bad Request: message is not modified');
        Object.assign(m, { text: p.text, entities: p.entities, reply_markup: p.reply_markup }); return { ok: true, result: m }; }
      case 'deleteMessage': return this.msgs.delete(id) ? { ok: true, result: true } : this.err(400, 'Bad Request: message to delete not found');
      case 'getChat': return { ok: true, result: { id: this.chat, pinned_message: this.msgs.get(this.pinned) } };
    }
    return this.err(404, 'Not Found');
  }
}
