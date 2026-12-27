// Two ways to reach friends, with one face. Inside claude.ai the page has a room that
// everybody with the page open can join; on a website the browsers talk to each other
// directly (WebRTC), and a public meeting point only helps them find each other.
export interface Link {
  /** This player's address. */
  readonly id: string;
  /** Slow news as text: names, who has which plane, when it starts. The newest one counts. */
  news(text: string): void;
  /** Fast state, many times a second. May get lost, the next one replaces it. */
  tick(bytes: Uint8Array): void;
  /** Call often: hands out what has arrived. */
  poll(): void;
  close(): void;
  onNews: (from: string, text: string) => void;
  onTick: (from: string, bytes: Uint8Array) => void;
  onLeave: (from: string) => void;
  /** The connection is gone for good. */
  onLost: () => void;
}
/** Errors with a text for the player. */
export class LinkError extends Error {}

const LETTERS = 'ABCDEFGHJKLMNPRSTUVZ23456789'; // none that look alike
export const newCode = () => Array.from(crypto.getRandomValues(new Uint32Array(4)), (n) => LETTERS[n % LETTERS.length]).join('');
/** What somebody typed, made comparable: only letters and digits, small ones count too. */
export const cleanCode = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4);

const NO_MATCH = 'Nema partije sa tim kodom. Proveri kod i da li je domaćin još tu.';
const wait = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));
const within = <T>(p: Promise<T>, ms: number, text: string) => Promise.race([p, wait(ms).then(() => { throw new LinkError(text); })]);
const toText = (b: Uint8Array) => { let s = ''; for (const x of b) s += String.fromCharCode(x); return btoa(s); };
const toBytes = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

abstract class Base implements Link {
  abstract readonly id: string;
  onNews: Link['onNews'] = () => {}; onTick: Link['onTick'] = () => {}; onLeave: Link['onLeave'] = () => {}; onLost: Link['onLost'] = () => {};
  abstract news(text: string): void; abstract tick(bytes: Uint8Array): void; abstract poll(): void; abstract close(): void;
}

// ---- inside claude.ai ------------------------------------------------------------
interface Peer { peer: string; sameTab: boolean; kind: string; presence: Record<string, unknown> }
interface Room { presence(p: Record<string, unknown>): Promise<void>; peers(): readonly Peer[]; connected(): boolean; leave(): Promise<void>; onPeers(f: () => void, e?: () => void): () => void }
interface Lobby { join(name: string): Promise<Room> }
type Claude = { use(name: 'room'): Promise<Lobby | null> };
const claude = () => (window as unknown as { claude?: Claude }).claude;

class RoomLink extends Base {
  id = '';
  private seen = new Map<string, Record<string, unknown>>(); private host = ''; private off = 0; private dead = false;
  constructor(private room: Room, private hosting: boolean) {
    super();
    room.onPeers(() => {}, () => { this.dead = true; });
    void room.presence(hosting ? { host: 1 } : { guest: 1 });
  }
  hostHere() { return this.room.peers().find((p) => !p.sameTab && p.presence.host === 1)?.peer ?? ''; }
  follow(host: string) { this.host = host; }
  news(text: string) { this.room.presence({ news: text }).catch(() => {}); }
  tick(b: Uint8Array) { this.room.presence({ tick: toText(b) }).catch(() => {}); }
  poll() {
    if (this.dead) return this.onLost();
    this.off = this.room.connected() ? 0 : this.off || Date.now();
    if (this.off && Date.now() - this.off > 8000) return this.onLost();
    const here = new Set<string>();
    for (const p of this.room.peers()) {
      if (p.sameTab) { this.id = p.peer; continue; }
      if (p.kind !== 'viewer' || (this.hosting ? p.presence.guest !== 1 : p.peer !== this.host)) continue;
      here.add(p.peer);
      const old = this.seen.get(p.peer), now = p.presence;
      if (old === now) continue;
      this.seen.set(p.peer, now);
      if (typeof now.news === 'string' && now.news !== old?.news) this.onNews(p.peer, now.news);
      if (typeof now.tick === 'string' && now.tick !== old?.tick) { let b: Uint8Array | undefined; try { b = toBytes(now.tick); } catch { /* not ours */ } if (b) this.onTick(p.peer, b); }
    }
    if (!this.off) for (const id of [...this.seen.keys()]) if (!here.has(id)) { this.seen.delete(id); this.onLeave(id); }
  }
  close() { this.room.leave().catch(() => {}); }
}
let lobby: Promise<Lobby | null> | undefined;
async function openRoom(code: string, hosting: boolean) {
  lobby ??= claude()!.use('room');
  const l = await within(lobby, 20000, 'Veza sa claude.ai kasni. Osveži stranicu i probaj ponovo.');
  if (!l) { lobby = undefined; throw new LinkError('Ovde ne može da se otvori partija. Prijavi se na claude.ai i osveži stranicu.'); }
  let room: Room;
  try { room = await l.join('craftlord-' + code.toLowerCase()); } catch { throw new LinkError('Veza nije uspela. Probaj ponovo.'); }
  const link = new RoomLink(room, hosting);
  // Everybody in the room answers within a moment.
  for (let i = 0; i < (hosting ? 8 : 40); i++) {
    await wait(200);
    const host = link.hostHere();
    if (host && hosting) { link.close(); return undefined; } // the code is taken
    if (host) { link.follow(host); break; }
  }
  if (!hosting && !link.hostHere()) { link.close(); throw new LinkError(NO_MATCH); }
  for (let i = 0; i < 25 && !link.id; i++) { link.poll(); if (!link.id) await wait(200); }
  return link;
}

// ---- on a website ------------------------------------------------------------------
type Conn = import('peerjs').DataConnection;
class PeerLink extends Base {
  readonly id: string;
  private box: [string, unknown][] = []; private left: string[] = []; private last = ''; private gone = false; private conns = new Map<string, { c: Conn; fast?: RTCDataChannel }>();
  constructor(private peer: import('peerjs').Peer, private hosting: boolean, host?: Conn) {
    super();
    this.id = peer.id;
    if (host) this.take(host);
    if (hosting) peer.on('connection', (c) => { c.on('open', () => { if (this.conns.size < 7) { this.take(c); if (this.last) void c.send(this.last); } else c.close(); }); });
    // Friends who are already in stay connected without the meeting point; new ones need it.
    peer.on('disconnected', () => { if (!this.gone) setTimeout(() => { if (!this.gone && !peer.destroyed) peer.reconnect(); }, 2000); });
  }
  private take(c: Conn) {
    const mine: { c: Conn; fast?: RTCDataChannel } = { c };
    this.conns.set(c.peer, mine);
    const put = (d: unknown) => { if (this.box.length < 600) this.box.push([c.peer, d]); };
    c.on('data', put);
    // The usual channel sends lost packets again, which clogs a weak line with old news.
    // This one does not. Both sides open it under the same number, so it needs no talks.
    try {
      const f = c.peerConnection.createDataChannel('fast', { negotiated: true, id: 77, ordered: false, maxRetransmits: 0 });
      f.binaryType = 'arraybuffer'; f.onmessage = (e) => put(e.data); mine.fast = f;
    } catch { /* then the usual one has to do */ }
    const end = () => { if (this.conns.delete(c.peer)) this.left.push(c.peer); };
    c.on('close', end); c.on('error', end); c.on('iceStateChanged', (s) => { if (s === 'failed' || s === 'closed') end(); });
  }
  news(text: string) { this.last = text; for (const { c } of this.conns.values()) if (c.open) void c.send(text); }
  tick(b: Uint8Array) {
    for (const { c, fast } of this.conns.values()) {
      // Something still waits to be sent: the line is full, so skip this one. A newer state follows soon.
      if (fast?.readyState === 'open') { if (fast.bufferedAmount < 1200) try { fast.send(b as Uint8Array<ArrayBuffer>); } catch { /* closing */ } }
      else if (c.open && (c.dataChannel?.bufferedAmount ?? 0) < 1200) void c.send(b);
    }
  }
  poll() {
    const box = this.box; this.box = [];
    for (const [from, d] of box) {
      if (typeof d === 'string') { if (d.length < 20000) this.onNews(from, d); }
      else if (d instanceof ArrayBuffer) this.onTick(from, new Uint8Array(d));
      else if (ArrayBuffer.isView(d)) this.onTick(from, new Uint8Array(d.buffer, d.byteOffset, d.byteLength));
    }
    const left = this.left; this.left = [];
    for (const id of left) { if (this.hosting) this.onLeave(id); else this.onLost(); }
  }
  close() { this.gone = true; this.peer.destroy(); }
}
async function openPeer(code: string, hosting: boolean): Promise<Link | undefined> {
  if (import.meta.env.MODE === 'single') throw new LinkError('Partija sa drugarima radi na claude.ai i na sajtu, ne iz sačuvanog fajla.');
  const { Peer } = await import('peerjs'), at = import.meta.env.VITE_MEETING_POINT as string | undefined; // host:port of your own, if any
  const u = at ? new URL(at) : undefined, own = u && { host: u.hostname, port: +u.port, path: u.pathname, secure: u.protocol === 'https:' };
  const name = 'craftlord-' + code.toLowerCase(), peer = hosting ? new Peer(name, { ...own }) : new Peer({ ...own });
  try {
    const taken = await within(new Promise<boolean>((ok, no) => {
      peer.on('open', () => ok(false));
      peer.on('error', (e) => { if (e.type === 'unavailable-id') ok(true); else no(new LinkError('Veza nije uspela. Proveri internet i probaj ponovo.')); });
    }), 15000, 'Veza kasni. Probaj ponovo.');
    if (taken) { peer.destroy(); return undefined; }
    if (hosting) return new PeerLink(peer, true);
    const c = peer.connect(name, { reliable: true, serialization: 'raw' });
    await within(new Promise<void>((ok, no) => { c.on('open', () => ok()); c.on('error', () => no(new LinkError(NO_MATCH))); peer.on('error', (e) => no(new LinkError(e.type === 'peer-unavailable' ? NO_MATCH : 'Veza nije uspela. Probaj ponovo.'))); }),
      15000, 'Domaćin postoji, ali veza između vas ne prolazi. Probajte sa druge mreže.');
    return new PeerLink(peer, false, c);
  } catch (e) { peer.destroy(); throw e; }
}

const open = (code: string, hosting: boolean) => (claude() ? openRoom(code, hosting) : openPeer(code, hosting));
export async function hostLink(): Promise<{ link: Link; code: string }> {
  for (let i = 0; i < 5; i++) { const code = newCode(), link = await open(code, true); if (link) return { link, code }; }
  throw new LinkError('Veza nije uspela. Probaj ponovo.');
}
export async function joinLink(code: string): Promise<Link> {
  const link = await open(code, false);
  if (!link) throw new LinkError(NO_MATCH);
  return link;
}
