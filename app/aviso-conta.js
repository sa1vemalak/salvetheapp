/* salvetheapp · "Avisos no celular" para qualquer pessoa (não só o dono do app).
   Liga a notificação do app neste aparelho (web push, o mesmo sw.js do painel de admin): o aparelho dá o endereço de
   entrega e a função avisosConta (server/functions/avisos.js) guarda em avisosConta/{id}, ligado à conta de quem entrou.
   Hoje chegam assim: "uso ilimitado liberado" (para o dono da banda) e os avisos do salvetheapp para todos.
   No iPhone/iPad só funciona com o app instalado na tela de início (iOS 16.4 ou mais novo); no Android, no Chrome.
   Usado pela tela da banda (index.html › Band) e pelo aviso que aparece ao abrir o app (index.html › Novidades). */
(() => {
  'use strict';
  const URL_AVISOS = 'https://southamerica-east1-salvetheapp-3cceb.cloudfunctions.net/avisosConta';
  const T = window.__testAvisosConta || {};   // tests: a fake browser and a fake server
  const ehIOS = () => T.ios != null ? T.ios : /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const instalado = () => T.instalado != null ? T.instalado : (matchMedia('(display-mode: standalone)').matches || navigator.standalone === true);
  const temPush = () => T.temPush != null ? T.temPush : ('serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window);
  const permissao = () => T.permissao || (window.Notification ? Notification.permission : 'default');
  const pedePermissao = () => T.pedePermissao ? T.pedePermissao() : Notification.requestPermission();
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  const toast = m => (window.salveApp && window.salveApp.toast ? window.salveApp.toast(m) : console.log(m));
  function aparelhoAqui() {
    const u = navigator.userAgent;
    if (/iPad/.test(u) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)) return 'iPad';
    if (/iPhone/.test(u)) return 'iPhone';
    if (/Android/.test(u)) return 'Android';
    return /Mac/.test(u) ? 'Mac' : /Windows/.test(u) ? 'Windows' : 'computador';
  }
  const b64 = s => { const p = '='.repeat((4 - s.length % 4) % 4), r = atob((s + p).replace(/-/g, '+').replace(/_/g, '/')); return Uint8Array.from(r, c => c.charCodeAt(0)); };
  async function idDoEndpoint(endpoint) {
    const h = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(String(endpoint)));
    return Array.from(new Uint8Array(h), x => x.toString(16).padStart(2, '0')).join('').slice(0, 32);
  }
  async function registro() {
    if (T.registro) return T.registro;
    const reg = await navigator.serviceWorker.register('sw.js', { scope: './' });
    await navigator.serviceWorker.ready; return reg;
  }
  async function chamar(corpo) {
    if (T.chamar) return T.chamar(corpo);
    const tk = window.SALVE && await SALVE.token();
    if (!tk) throw new Error('Entre no app primeiro.');
    const r = await fetch(URL_AVISOS, { method: 'POST', headers: { Authorization: 'Bearer ' + tk, 'Content-Type': 'application/json' }, body: JSON.stringify(corpo) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.erro || 'Não consegui agora. Tente de novo daqui a pouco.');
    return j;
  }
  async function inscricaoAqui() {
    try { return T.inscricao !== undefined ? T.inscricao : await (await registro()).pushManager.getSubscription(); } catch { return null; }
  }
  // is the alert on for this device (for this account)? { pode, ligado, estado, sub, j }
  async function situacao() {
    if (!temPush()) return { pode: false, ligado: false };
    let estado = null;
    try { estado = await chamar({ fazer: 'estado' }); } catch { return { pode: false, ligado: false, foraDoAr: true }; }
    if (!estado || !estado.publica) return { pode: false, ligado: false, foraDoAr: true };
    const sub = permissao() === 'granted' ? await inscricaoAqui() : null;
    const j = sub && (sub.toJSON ? sub.toJSON() : sub);
    const idAqui = j && j.endpoint ? await idDoEndpoint(j.endpoint) : '';
    return { pode: true, ligado: !!idAqui && (estado.aparelhos || []).some(a => a.id === idAqui), estado, sub, j };
  }
  async function ativar(publica) {
    const perm = await pedePermissao();   // first thing after the tap (the iPhone only asks from a tap)
    if (perm !== 'granted') { toast('Sem permissão o aviso não chega. Toque em "Ativar avisos" de novo e escolha "Permitir".'); return false; }
    const reg = await registro();
    const velha = await reg.pushManager.getSubscription();   // an old address may be dead or use other keys: start fresh
    if (velha) { try { await velha.unsubscribe(); } catch {} }
    const s = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64(publica) });
    await chamar({ fazer: 'ligar', inscricao: s.toJSON ? s.toJSON() : s, aparelho: aparelhoAqui() });
    const t = await chamar({ fazer: 'testar' }).catch(() => null);
    toast(t && t.enviados ? 'Pronto! Mandei um aviso de teste para este aparelho.' : 'Ligado. Se o aviso de teste não chegar, toque em "Ativar avisos" de novo daqui a pouco.');
    return true;
  }

  /* the block "Avisos no celular": explains, turns on, tests, turns off. compacto = inside the notice that opens with the app */
  function card(box, compacto) {
    const corpo = el('div', 'avconta'); box.append(corpo);
    const botao = (rot, cls, fn) => { const b = el('button', 'btn ' + (cls || ''), rot); b.type = 'button';
      b.onclick = async () => { b.disabled = true; try { await fn(); } catch (e) { toast(e.message || 'Não consegui agora.'); } b.disabled = false; }; return b; };
    const desenha = async () => {
      corpo.replaceChildren(el('div', 'hint', 'conferindo este aparelho…'));
      const passos = [], botoes = el('div', 'brow'); botoes.style.justifyContent = 'flex-start';
      if (ehIOS() && !instalado()) {
        passos.push('No iPhone e no iPad o aviso só chega com o app instalado na tela de início. Toque em "Instalar o app", abra o salvetheapp pelo ícone e ligue aqui.');
        if (window.salveApp && window.salveApp.instalar) botoes.append(botao('Instalar o app', '', async () => window.salveApp.instalar()));
      } else if (!temPush()) {
        passos.push('Este navegador não recebe avisos. No Android use o Chrome; no iPhone, o app instalado na tela de início.');
      } else if (permissao() === 'denied') {
        passos.push(ehIOS() ? 'Os avisos do salvetheapp estão bloqueados. Abra Ajustes › Notificações › salvetheapp, ligue "Permitir Notificações" e volte aqui.'
          : 'Os avisos do salvetheapp estão bloqueados neste navegador. Toque (ou clique) no cadeado ao lado do endereço › Permissões › Notificações › Permitir, e volte aqui.');
        botoes.append(botao('Já liberei', '', desenha));
      } else {
        const s = await situacao();
        if (s.foraDoAr) passos.push('Os avisos no celular ainda não estão no ar. Tente de novo mais tarde.');
        else if (s.ligado) {
          corpo.dataset.estado = 'ligado';
          passos.push('Ligado neste aparelho. Os avisos chegam aqui mesmo com o app fechado.');
          if (!compacto) botoes.append(botao('Mandar um aviso de teste', '', async () => { const r = await chamar({ fazer: 'testar' });
            toast(r.enviados ? 'Aviso de teste enviado. Deve chegar em alguns segundos.' : 'Não consegui entregar. Desligue e ative de novo.'); }),
          botao('Desligar neste aparelho', '', async () => {
            await chamar({ fazer: 'desligar', inscricao: { endpoint: s.j.endpoint } });
            try { if (s.sub && s.sub.unsubscribe) await s.sub.unsubscribe(); } catch {}
            toast('Este aparelho não recebe mais os avisos.'); desenha(); }));
        } else {
          corpo.dataset.estado = 'desligado';
          passos.push(compacto ? 'Quer receber os próximos avisos no celular, mesmo com o app fechado?' : 'Receba no celular os avisos da sua banda e do salvetheapp, mesmo com o app fechado. Toque em "Ativar avisos" e, quando o aparelho perguntar, escolha "Permitir".');
          botoes.append(botao('Ativar avisos neste aparelho', compacto ? '' : 'primary', async () => { if (await ativar(s.estado.publica)) desenha(); }));
        }
      }
      corpo.replaceChildren(...passos.map(t => el('div', 'hint', t)), ...(botoes.children.length ? [botoes] : []));
    };
    desenha();
    return { desenha };
  }
  window.AvisoConta = { card, situacao, instalado, temPush };
})();
