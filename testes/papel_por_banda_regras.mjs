// Papel por banda no banco de dados (emulador, sem tocar no projeto de verdade): a mesma pessoa é DONA da banda A
// e só MÚSICO da banda B. Confere que as regras dão a ela poder de dono só na A, e as leituras que app-src/shim.js usa
// para manter a lista "Suas bandas" em dia (papel trocado pelo dono; banda de onde a pessoa foi tirada sai da lista).
// Rodar a partir desta pasta (precisa de Java e Node):
//   npm i --no-save firebase-tools @firebase/rules-unit-testing firebase
//   npx firebase-tools emulators:exec --only firestore --project demo-salve "node papel_por_banda_regras.mjs"
import { initializeTestEnvironment, assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import { doc, setDoc, updateDoc, deleteDoc, getDoc, deleteField, FieldPath } from 'firebase/firestore';
import fs from 'fs';
const env = await initializeTestEnvironment({ projectId: 'demo-salve', firestore: { rules: fs.readFileSync(new URL('../firebase/firestore.rules', import.meta.url), 'utf8'), host: '127.0.0.1', port: 8089 } });
const now = Date.now();
await env.withSecurityRulesDisabled(async c => { const d = c.firestore();
  await setDoc(doc(d, 'bands/A'), { name: 'Banda do Zé', owner: 'ze', createdAt: 1 });
  await setDoc(doc(d, 'bands/A/members/ze'), { role: 'dono' });
  await setDoc(doc(d, 'bands/A/members/ana'), { role: 'musico' });
  await setDoc(doc(d, 'bands/B'), { name: 'Poesia Acústica', owner: 'malak', createdAt: 1 });
  await setDoc(doc(d, 'bands/B/members/malak'), { role: 'dono' });
  await setDoc(doc(d, 'bands/B/members/ze'), { role: 'musico' });
  await setDoc(doc(d, 'bands/B/members/bia'), { role: 'musico' });
  await setDoc(doc(d, 'bands/B/propostas/P1'), { autor: 'bia', musica: 'x', parte: 'trumpet', mudancas: [1], status: 'aberta', criadoEm: 1 });
  await setDoc(doc(d, 'users/ze'), { bands: { A: { name: 'Banda do Zé', role: 'dono' }, B: { name: 'Poesia Acústica', role: 'musico' } } }); });
const db = u => env.authenticatedContext(u).firestore();
const ze = db('ze');
let ok = 0, fail = 0; const t = async (n, p) => { try { await p; ok++; console.log('ok  ', n); } catch (e) { fail++; console.log('FAIL', n, e.message.split('\n')[0]); } };

// na banda A ele é dono
await t('A: dono edita música', assertSucceeds(setDoc(doc(ze, 'bands/A/songs/s1'), { title: 'Nova' })));
await t('A: dono cria convite', assertSucceeds(setDoc(doc(ze, 'bands/A/invites/I1'), { role: 'musico', bandName: 'Banda do Zé', createdAt: now, by: 'ze' })));
await t('A: dono troca papel de alguém', assertSucceeds(updateDoc(doc(ze, 'bands/A/members/ana'), { role: 'editor' })));
await t('A: dono muda nome da banda', assertSucceeds(updateDoc(doc(ze, 'bands/A'), { name: 'Banda do Zé 2' })));
// na banda B, a mesma pessoa é só músico
await t('B: músico lê a banda', assertSucceeds(getDoc(doc(ze, 'bands/B'))));
await t('B: músico NÃO edita música', assertFails(setDoc(doc(ze, 'bands/B/songs/s1'), { title: 'Nova' })));
await t('B: músico NÃO cria convite', assertFails(setDoc(doc(ze, 'bands/B/invites/I2'), { role: 'musico', createdAt: now, by: 'ze' })));
await t('B: músico NÃO troca papel de ninguém', assertFails(updateDoc(doc(ze, 'bands/B/members/bia'), { role: 'editor' })));
await t('B: músico NÃO vira dono sozinho', assertFails(updateDoc(doc(ze, 'bands/B/members/ze'), { role: 'editor' })));
await t('B: músico NÃO aprova proposta', assertFails(updateDoc(doc(ze, 'bands/B/propostas/P1'), { status: 'aprovada', decididoEm: now, decididoPor: 'ze' })));
await t('B: músico NÃO apaga a banda', assertFails(deleteDoc(doc(ze, 'bands/B'))));
await t('B: músico NÃO entra de novo como dono', assertFails(setDoc(doc(ze, 'bands/B/members/ze'), { role: 'dono', joinedAt: now })));

// o dono da B troca o Zé para editor: ao abrir a B, o app lê o papel novo e atualiza a lista "Suas bandas"
await t('dono da B troca o Zé para editor', assertSucceeds(updateDoc(doc(db('malak'), 'bands/B/members/ze'), { role: 'editor' })));
const m = await getDoc(doc(ze, 'bands/B/members/ze'));
await t('o app lê o papel novo na B (editor)', Promise.resolve().then(() => { if (m.data().role !== 'editor') throw new Error(m.data().role); }));
await t('B: agora edita música', assertSucceeds(setDoc(doc(ze, 'bands/B/songs/s2'), { title: 'Outra' })));
await t('a lista dele se atualiza (noteBand)', assertSucceeds(setDoc(doc(ze, 'users/ze'), { bands: { B: { name: 'Poesia Acústica', role: 'editor' } } }, { merge: true })));
let u = (await getDoc(doc(ze, 'users/ze'))).data().bands;
await t('a lista guarda os dois papéis certos (A dono, B editor)', Promise.resolve().then(() => { if (u.A.role !== 'dono' || u.B.role !== 'editor') throw new Error(JSON.stringify(u)); }));

// o dono da B tira o Zé da banda: a leitura dá "permission-denied" (é nisso que o app se baseia) e a B sai da lista dele
await t('dono da B tira o Zé', assertSucceeds(deleteDoc(doc(db('malak'), 'bands/B/members/ze'))));
const negado = await getDoc(doc(ze, 'bands/B/members/ze')).then(() => 'leu', e => e.code);
await t('fora da B: ler a B dá permission-denied', Promise.resolve().then(() => { if (negado !== 'permission-denied') throw new Error(negado); }));
await t('a B sai da lista dele (forgetBand)', assertSucceeds(updateDoc(doc(ze, 'users/ze'), new FieldPath('bands', 'B'), deleteField())));
u = (await getDoc(doc(ze, 'users/ze'))).data().bands;
await t('a A continua na lista, como dono', Promise.resolve().then(() => { if (u.B || !u.A || u.A.role !== 'dono') throw new Error(JSON.stringify(u)); }));
await t('ninguém mexe na lista de outra pessoa', assertFails(updateDoc(doc(db('malak'), 'users/ze'), new FieldPath('bands', 'A'), deleteField())));
await t('A: continua dono depois de sair da B', assertSucceeds(setDoc(doc(ze, 'bands/A/songs/s3'), { title: 'Mais uma' })));

console.log(`\n${ok} ok, ${fail} falharam`);
await env.cleanup(); process.exit(fail ? 1 : 0);
