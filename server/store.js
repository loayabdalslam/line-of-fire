// Tiny crash-safe JSON persistence: war state + player careers.
import fs from 'node:fs';
import path from 'node:path';
import { START_CASH } from '../shared/config.js';

export class Store {
  constructor(dir) {
    fs.mkdirSync(dir, { recursive: true }); this.file = path.join(dir, 'war.json'); this.data = {};
    try { this.data = JSON.parse(fs.readFileSync(this.file, 'utf8')); }
    catch (e) { if (e.code !== 'ENOENT') { console.error('war.json unreadable, keeping a copy:', e.message); try { fs.copyFileSync(this.file, this.file + '.bad'); } catch { } } }
    this.data.profiles ||= {};
  }
  profile(token, name) {
    const p = (token && Object.hasOwn(this.data.profiles, token) && this.data.profiles[token]) || { xp: 0, kills: 0, deaths: 0, revives: 0 };
    p.cash ??= START_CASH + Math.round(p.xp / 4); p.own ||= []; p.eq ||= {}; p.name = name; p.seen = Date.now(); if (token) this.data.profiles[token] = p;
    return p;
  }
  top(n) { return Object.values(this.data.profiles).sort((a, b) => b.xp - a.xp).slice(0, n).map(({ name, xp, kills, deaths, revives }) => ({ name, xp, kills, deaths, revives })); }
  save() {
    const ids = Object.keys(this.data.profiles);
    if (ids.length > 20000) ids.sort((a, b) => this.data.profiles[a].seen - this.data.profiles[b].seen).slice(0, ids.length - 20000).forEach(i => delete this.data.profiles[i]);
    try { fs.writeFileSync(this.file + '.tmp', JSON.stringify(this.data)); fs.renameSync(this.file + '.tmp', this.file); } catch (e) { console.error('save failed', e.message); }
  }
}
