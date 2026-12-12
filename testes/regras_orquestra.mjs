// Regras do Firestore da orquestra (estante de cada um e chefe de naipe), no emulador, sem tocar no projeto de verdade.
// Rodar como o regras_firestore.mjs, a partir desta pasta (precisa de Java e Node):
//   npm i --no-save firebase-tools @firebase/rules-unit-testing firebase
//   npx firebase-tools emulators:exec --only firestore --project demo-salve "node regras_orquestra.mjs"
import { initializeTestEnvironment, assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import { doc, setDoc, getDoc, getDocs, collection, updateDoc, deleteDoc, writeBatch } from 'firebase/firestore';
import fs from 'fs';
const env = await initializeTestEnvironment({ projectId: 'demo-salve', firestore: { rules: fs.readFileSync(new URL('../firebase/firestore.rules', import.meta.url), 'utf8'), host: '127.0.0.1', port: 8089 } });
await env.withSecurityRulesDisabled(async c => { const d = c.firestore();
  await setDoc(doc(d, 'bands/O'), { name: 'Orquestra', owner: 'dono', createdAt: 1 });
  await setDoc(doc(d, 'bands/O/members/dono'), { role: 'dono' });
  await setDoc(doc(d, 'bands/O/members/ed'), { role: 'editor' });
  await setDoc(doc(d, 'bands/O/members/spalla'), { role: 'musico', estante: 'violino 1', lider: true });
  await setDoc(doc(d, 'bands/O/members/vl2'), { role: 'musico', estante: 'violino 2' });
  await setDoc(doc(d, 'bands/O/members/semest'), { role: 'musico', lider: true });
  // the song says which desk each part is; 'velha' was never opened by an editor (no map yet)
  await setDoc(doc(d, 'bands/O/songs/sinf'), { title: 'Sinfonia', parts: [], naipes: { 'violino-i': 'violino 1', 'violino-ii': 'violino 2', grade: 'grade' } });
  await setDoc(doc(d, 'bands/O/songs/velha'), { title: 'Velha', parts: [] });
  await setDoc(doc(d, 'bands/O/ann/sinf__violino-ii__1'), { song: 'sinf', part: 'violino-ii', page: 1, strokes: [], notes: [], updated: 1 });
  await setDoc(doc(d, 'bands/O/ann/sinf__violino-i__2'), { song: 'sinf', part: 'violino-i', page: 2, strokes: [], notes: [], updated: 1 }); });
const db = u => env.authenticatedContext(u).firestore();
let ok = 0, fail = 0; const t = async (n, p) => { try { await p; ok++; console.log('ok  ', n); } catch (e) { fail++; console.log('FAIL', n, e.message.split('\n')[0]); } };
const ann = (song, part, page, extra = {}) => ({ song, part, page, strokes: [{ t: 'pen', c: '#d92b2b', w: 3, p: [1, 2, 3, 4] }], notes: [], updated: Date.now(), ...extra });

// the desk and the section leader in the member entry
await t('dono marca a estante de um músico', assertSucceeds(updateDoc(doc(db('dono'), 'bands/O/members/vl2'), { estante: 'viola' })));
await t('dono marca o chefe de naipe', assertSucceeds(updateDoc(doc(db('dono'), 'bands/O/members/vl2'), { lider: true, estante: 'violino 2' })));
await t('dono marca a própria estante (grade)', assertSucceeds(updateDoc(doc(db('dono'), 'bands/O/members/dono'), { estante: 'grade' })));
await t('dono continua trocando o papel (editor/músico)', assertSucceeds(updateDoc(doc(db('dono'), 'bands/O/members/ed'), { role: 'musico' })));
await t('dono NÃO vira outro em dono', assertFails(updateDoc(doc(db('dono'), 'bands/O/members/ed'), { role: 'dono' })));
await t('dono NÃO muda o nome que a pessoa escreveu', assertFails(updateDoc(doc(db('dono'), 'bands/O/members/ed'), { name: 'Outro' })));
await t('estante grande demais é recusada', assertFails(updateDoc(doc(db('dono'), 'bands/O/members/ed'), { estante: 'x'.repeat(61) })));
await env.withSecurityRulesDisabled(async c => { await setDoc(doc(c.firestore(), 'bands/O/members/vl2'), { role: 'musico', estante: 'violino 2' }); await setDoc(doc(c.firestore(), 'bands/O/members/ed'), { role: 'editor' }); });
await t('músico escolhe a própria estante', assertSucceeds(updateDoc(doc(db('vl2'), 'bands/O/members/vl2'), { estante: 'viola' })));
await t('músico NÃO se faz chefe de naipe', assertFails(updateDoc(doc(db('vl2'), 'bands/O/members/vl2'), { lider: true })));
await t('músico NÃO muda a estante de outro', assertFails(updateDoc(doc(db('vl2'), 'bands/O/members/spalla'), { estante: 'viola' })));
await t('músico NÃO muda o próprio papel', assertFails(updateDoc(doc(db('vl2'), 'bands/O/members/vl2'), { role: 'editor' })));
await t('chefe de naipe NÃO troca a própria estante (só o dono)', assertFails(updateDoc(doc(db('spalla'), 'bands/O/members/spalla'), { estante: 'violino 2' })));
await t('editor NÃO marca estante nem chefe (só o dono)', assertFails(updateDoc(doc(db('ed'), 'bands/O/members/vl2'), { lider: true })));
await t('entrar por convite NÃO traz chefe de naipe junto', assertFails(setDoc(doc(db('novo'), 'bands/O/members/novo'), { role: 'musico', invite: 'X', lider: true })));

// the section leader writes the shared notes ("Banda toda") of their own part only
await t('spalla anota na parte do Violino I', assertSucceeds(setDoc(doc(db('spalla'), 'bands/O/ann/sinf__violino-i__1'), ann('sinf', 'violino-i', 1, { H: 1414 }))));
await t('spalla muda a anotação do Violino I', assertSucceeds(setDoc(doc(db('spalla'), 'bands/O/ann/sinf__violino-i__2'), ann('sinf', 'violino-i', 2))));
await t('spalla apaga a anotação do Violino I', assertSucceeds(deleteDoc(doc(db('spalla'), 'bands/O/ann/sinf__violino-i__2'))));
await t('spalla NÃO anota no Violino II', assertFails(setDoc(doc(db('spalla'), 'bands/O/ann/sinf__violino-ii__1'), ann('sinf', 'violino-ii', 1))));
await t('spalla NÃO apaga a do Violino II', assertFails(deleteDoc(doc(db('spalla'), 'bands/O/ann/sinf__violino-ii__1'))));
await t('spalla NÃO anota na grade', assertFails(setDoc(doc(db('spalla'), 'bands/O/ann/sinf__grade__1'), ann('sinf', 'grade', 1))));
await t('spalla NÃO disfarça: o nome do documento tem que ser o da parte', assertFails(setDoc(doc(db('spalla'), 'bands/O/ann/sinf__violino-ii__3'), ann('sinf', 'violino-i', 3))));
await t('spalla NÃO anota em música sem o mapa das estantes', assertFails(setDoc(doc(db('spalla'), 'bands/O/ann/velha__violino-i__1'), ann('velha', 'violino-i', 1))));
await t('spalla NÃO põe campo estranho', assertFails(setDoc(doc(db('spalla'), 'bands/O/ann/sinf__violino-i__4'), ann('sinf', 'violino-i', 4, { lixo: 1 }))));
await t('spalla NÃO mexe na música', assertFails(updateDoc(doc(db('spalla'), 'bands/O/songs/sinf'), { naipes: { 'violino-ii': 'violino 1' } })));
await t('músico comum (não chefe) NÃO anota na Banda toda', assertFails(setDoc(doc(db('vl2'), 'bands/O/ann/sinf__violino-ii__5'), ann('sinf', 'violino-ii', 5))));
await t('chefe sem estante NÃO anota', assertFails(setDoc(doc(db('semest'), 'bands/O/ann/sinf__violino-i__5'), ann('sinf', 'violino-i', 5))));
await t('quem é de fora NÃO anota', assertFails(setDoc(doc(db('fora'), 'bands/O/ann/sinf__violino-i__6'), ann('sinf', 'violino-i', 6))));
await t('editor continua anotando em qualquer parte', assertSucceeds(setDoc(doc(db('ed'), 'bands/O/ann/sinf__violino-ii__1'), ann('sinf', 'violino-ii', 1))));
await t('editor escreve o mapa das estantes da música', assertSucceeds(updateDoc(doc(db('ed'), 'bands/O/songs/velha'), { naipes: { 'violino-i': 'violino 1' } })));
await t('depois do mapa, o spalla anota na música velha', assertSucceeds(setDoc(doc(db('spalla'), 'bands/O/ann/velha__violino-i__1'), ann('velha', 'violino-i', 1))));

// an orchestra invite with the desk: everyone of the section uses the same link and lands on their part
await env.withSecurityRulesDisabled(async c => { await setDoc(doc(c.firestore(), 'bands/O/members/ed'), { role: 'editor' }); });
const agora = Date.now();
await t('editor cria link de músico com a estante Violino II', assertSucceeds(setDoc(doc(db('ed'), 'bands/O/invites/V2'), { role: 'musico', bandName: 'Orquestra', createdAt: agora, by: 'ed', estante: 'violino 2' })));
await t('link com estante grande demais é recusado', assertFails(setDoc(doc(db('ed'), 'bands/O/invites/V3'), { role: 'musico', createdAt: agora, by: 'ed', estante: 'x'.repeat(61) })));
await t('quem entra pelo link fica na estante do link', assertSucceeds(setDoc(doc(db('n1'), 'bands/O/members/n1'), { role: 'musico', invite: 'V2', estante: 'violino 2', joinedAt: agora })));
await t('quem entra NÃO escolhe outra estante na porta', assertFails(setDoc(doc(db('n2'), 'bands/O/members/n2'), { role: 'musico', invite: 'V2', estante: 'violino 1', joinedAt: agora })));
await t('app antigo entra pelo link sem a estante (escolhe depois)', assertSucceeds(setDoc(doc(db('n3'), 'bands/O/members/n3'), { role: 'musico', invite: 'V2', joinedAt: agora })));
await t('entrar com link NÃO traz chefe de naipe', assertFails(setDoc(doc(db('n4'), 'bands/O/members/n4'), { role: 'musico', invite: 'V2', estante: 'violino 2', lider: true })));
// the conductor's desk never comes by link: a member can read another member's invite code and come back with it
await t('nem editor nem dono criam link com a estante Grade', assertFails(setDoc(doc(db('ed'), 'bands/O/invites/G1'), { role: 'musico', createdAt: agora, by: 'ed', estante: 'grade' })));
await env.withSecurityRulesDisabled(async c => { await setDoc(doc(c.firestore(), 'bands/O/invites/GV'), { role: 'musico', createdAt: agora, by: 'ed', estante: 'grade' }); });
await t('um link antigo com Grade não faz ninguém entrar como regente', assertFails(setDoc(doc(db('n5'), 'bands/O/members/n5'), { role: 'musico', invite: 'GV', estante: 'grade', joinedAt: agora })));
await t('…mas a pessoa entra sem estante pelo mesmo link', assertSucceeds(setDoc(doc(db('n6'), 'bands/O/members/n6'), { role: 'musico', invite: 'GV', joinedAt: agora })));
// the conductor sends the bar to everyone's stand (regente/agora of the show)
await env.withSecurityRulesDisabled(async c => { const d = c.firestore();
  await setDoc(doc(d, 'bands/O/shows/S'), { name: 'Concerto', order: [] });
  await setDoc(doc(d, 'bands/O/members/maestro'), { role: 'musico', estante: 'grade' }); });
const reg = (by, extra = {}) => ({ song: 'sinf', bar: 45, by, nome: 'Maestro', t: Date.now(), ...extra });
await t('regente (estante Grade) manda o compasso', assertSucceeds(setDoc(doc(db('maestro'), 'bands/O/shows/S/regente/agora'), reg('maestro'))));
await t('regente manda só a música (compasso vazio)', assertSucceeds(setDoc(doc(db('maestro'), 'bands/O/shows/S/regente/agora'), reg('maestro', { bar: null }))));
await t('editor também rege', assertSucceeds(setDoc(doc(db('ed'), 'bands/O/shows/S/regente/agora'), reg('ed'))));
await t('músico lê o compasso do regente', assertSucceeds(getDoc(doc(db('vl2'), 'bands/O/shows/S/regente/agora'))));
await t('quem é de fora NÃO lê', assertFails(getDoc(doc(db('fora'), 'bands/O/shows/S/regente/agora'))));
await t('músico que não está na Grade NÃO rege', assertFails(setDoc(doc(db('vl2'), 'bands/O/shows/S/regente/agora'), reg('vl2'))));
await t('chefe de naipe NÃO rege', assertFails(setDoc(doc(db('spalla'), 'bands/O/shows/S/regente/agora'), reg('spalla'))));
await t('regente NÃO manda em nome de outro', assertFails(setDoc(doc(db('maestro'), 'bands/O/shows/S/regente/agora'), reg('ed'))));
await t('regente NÃO usa outro documento', assertFails(setDoc(doc(db('maestro'), 'bands/O/shows/S/regente/outro'), reg('maestro'))));
await t('regente NÃO põe campo estranho', assertFails(setDoc(doc(db('maestro'), 'bands/O/shows/S/regente/agora'), reg('maestro', { lixo: 1 }))));
await t('compasso tem que ser número inteiro', assertFails(setDoc(doc(db('maestro'), 'bands/O/shows/S/regente/agora'), reg('maestro', { bar: '45' }))));
await t('música vazia é recusada', assertFails(setDoc(doc(db('maestro'), 'bands/O/shows/S/regente/agora'), reg('maestro', { song: '' }))));
await t('regente NÃO muda o show', assertFails(updateDoc(doc(db('maestro'), 'bands/O/shows/S'), { name: 'Outro' })));
// the count (the pages turn by themselves): where the band is in the time line, its tempo and how far to go
await t('regente manda a contagem (idx, ritmo, ate)', assertSucceeds(setDoc(doc(db('maestro'), 'bands/O/shows/S/regente/agora'), reg('maestro', { idx: 44, ritmo: 0.94, ate: 45 }))));
await t('contagem parada (idx, ritmo e ate vazios)', assertSucceeds(setDoc(doc(db('maestro'), 'bands/O/shows/S/regente/agora'), reg('maestro', { idx: null, ritmo: null, ate: null }))));
await t('ritmo inteiro (1) também vale', assertSucceeds(setDoc(doc(db('maestro'), 'bands/O/shows/S/regente/agora'), reg('maestro', { idx: 0, ritmo: 1 }))));
await t('idx negativo é recusado', assertFails(setDoc(doc(db('maestro'), 'bands/O/shows/S/regente/agora'), reg('maestro', { idx: -1 }))));
await t('idx quebrado é recusado', assertFails(setDoc(doc(db('maestro'), 'bands/O/shows/S/regente/agora'), reg('maestro', { idx: 1.5 }))));
await t('ritmo absurdo (9) é recusado', assertFails(setDoc(doc(db('maestro'), 'bands/O/shows/S/regente/agora'), reg('maestro', { idx: 1, ritmo: 9 }))));
await t('ritmo em texto é recusado', assertFails(setDoc(doc(db('maestro'), 'bands/O/shows/S/regente/agora'), reg('maestro', { idx: 1, ritmo: '1' }))));
await t('regente manda onde a banda está no meio do compasso (pos)', assertSucceeds(setDoc(doc(db('maestro'), 'bands/O/shows/S/regente/agora'), reg('maestro', { idx: 3, ritmo: 0.5, pos: 7.375 }))));
await t('pos negativo é recusado', assertFails(setDoc(doc(db('maestro'), 'bands/O/shows/S/regente/agora'), reg('maestro', { idx: 3, pos: -1 }))));
await t('pos em texto é recusado', assertFails(setDoc(doc(db('maestro'), 'bands/O/shows/S/regente/agora'), reg('maestro', { idx: 3, pos: '7' }))));
await t('regente manda o andamento escolhido numa música sem andamento (tempos)', assertSucceeds(setDoc(doc(db('maestro'), 'bands/O/shows/S/regente/agora'), reg('maestro', { idx: 1, ritmo: 1.8, tempos: 3 }))));
await t('tempos 0 (compassos da partitura do app) vale', assertSucceeds(setDoc(doc(db('maestro'), 'bands/O/shows/S/regente/agora'), reg('maestro', { idx: 0, ritmo: 2.35, tempos: 0 }))));
await t('tempos quebrado, grande demais ou em texto é recusado', assertFails(setDoc(doc(db('maestro'), 'bands/O/shows/S/regente/agora'), reg('maestro', { idx: 1, tempos: 1.5 }))).then(() => assertFails(setDoc(doc(db('maestro'), 'bands/O/shows/S/regente/agora'), reg('maestro', { idx: 1, tempos: 33 })))).then(() => assertFails(setDoc(doc(db('maestro'), 'bands/O/shows/S/regente/agora'), reg('maestro', { idx: 1, tempos: '3' })))));
await t('ate grande demais é recusado', assertFails(setDoc(doc(db('maestro'), 'bands/O/shows/S/regente/agora'), reg('maestro', { idx: 1, ate: 999999 }))));
await t('músico que não está na Grade NÃO manda contagem', assertFails(setDoc(doc(db('vl2'), 'bands/O/shows/S/regente/agora'), reg('vl2', { idx: 1, ritmo: 1 }))));
await t('regente NÃO manda com a hora errada (1 h no futuro)', assertFails(setDoc(doc(db('maestro'), 'bands/O/shows/S/regente/agora'), reg('maestro', { t: Date.now() + 3600e3 }))));
await env.withSecurityRulesDisabled(async c => { await setDoc(doc(c.firestore(), 'bands/O/members/vl2'), { role: 'musico', estante: 'violino 2' }); });
await t('músico NÃO se dá a Grade (só o dono escolhe quem rege)', assertFails(updateDoc(doc(db('vl2'), 'bands/O/members/vl2'), { estante: 'grade' })));
await t('…e continua sem reger', assertFails(setDoc(doc(db('vl2'), 'bands/O/shows/S/regente/agora'), reg('vl2'))));
await t('dono dá a Grade a um músico', assertSucceeds(updateDoc(doc(db('dono'), 'bands/O/members/vl2'), { estante: 'grade' })));
await t('…e ele rege', assertSucceeds(setDoc(doc(db('vl2'), 'bands/O/shows/S/regente/agora'), reg('vl2'))));
await t('quem rege pode sair da Grade sozinho', assertSucceeds(updateDoc(doc(db('vl2'), 'bands/O/members/vl2'), { estante: 'viola' })));
await t('regente NÃO mexe no Seguir a DAW', assertFails(setDoc(doc(db('maestro'), 'bands/O/shows/S/logic/live'), { bar: 1 })));
// the invite code stays apart from the member entry (joins/{uid}): a musician cannot copy an editor's code and come back as editor
const entrar = (u, code, role, extra = {}) => { const d = db(u), b = writeBatch(d);
  b.set(doc(d, `bands/O/joins/${u}`), { invite: code, t: Date.now() }); b.set(doc(d, `bands/O/members/${u}`), { role, joinedAt: Date.now(), ...extra }); return b.commit(); };
await t('editor cria link de editor', assertSucceeds(setDoc(doc(db('ed'), 'bands/O/invites/ED1'), { role: 'editor', createdAt: Date.now(), by: 'ed' })));
await t('pessoa nova entra como editor pelo link (código guardado à parte)', assertSucceeds(entrar('ne1', 'ED1', 'editor')));
await t('a entrada na banda NÃO mostra o código do convite', assertSucceeds(getDoc(doc(db('vl2'), 'bands/O/members/ne1')).then(r => { if ('invite' in r.data()) throw new Error('código à mostra'); })));
await t('músico NÃO lê o código de outra pessoa', assertFails(getDoc(doc(db('vl2'), 'bands/O/joins/ne1'))));
await t('a própria pessoa e o editor leem o código', assertSucceeds(Promise.all([getDoc(doc(db('ne1'), 'bands/O/joins/ne1')), getDoc(doc(db('ed'), 'bands/O/joins/ne1'))])));
await t('NÃO entra como editor com o código escrito na entrada (como o app antigo)', assertFails(setDoc(doc(db('ne2'), 'bands/O/members/ne2'), { role: 'editor', invite: 'ED1', joinedAt: Date.now() })));
await t('NÃO entra como editor sem código nenhum', assertFails(setDoc(doc(db('ne3'), 'bands/O/members/ne3'), { role: 'editor', joinedAt: Date.now() })));
await t('NÃO entra como editor com código de músico', assertFails(entrar('ne4', 'V2', 'editor')));
await t('NÃO entra como editor com código inventado', assertFails(entrar('ne5', 'NADA', 'editor')));
await t('pessoa nova entra como músico pelo app novo, na estante do link', assertSucceeds(entrar('ne6', 'V2', 'musico', { estante: 'violino 2' })));
await t('músico NÃO lista os convites da banda (os códigos)', assertFails(getDocs(collection(db('vl2'), 'bands/O/invites'))));
await t('músico NÃO lista os códigos de entrada', assertFails(getDocs(collection(db('vl2'), 'bands/O/joins'))));
await t('editor lista os convites', assertSucceeds(getDocs(collection(db('ed'), 'bands/O/invites'))));
await t('músico abre um convite pelo código que recebeu', assertSucceeds(getDoc(doc(db('vl2'), 'bands/O/invites/V2'))));
await t('NÃO escreve o código de outra pessoa', assertFails(setDoc(doc(db('vl2'), 'bands/O/joins/ne1'), { invite: 'V2' })));
await t('código à parte NÃO aceita campo extra', assertFails(setDoc(doc(db('ne7'), 'bands/O/joins/ne7'), { invite: 'V2', role: 'editor' })));
await env.cleanup();
console.log(`\n${ok} ok, ${fail} falhas`);
process.exit(fail ? 1 : 0);
