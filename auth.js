/* ============================================================
   NEXUS AI — contas de usuário (Supabase Auth)
   Login/cadastro por e-mail + senha, recuperação de senha,
   troca de senha e sincronização dos dados por usuário.

   Sem configuração (supabase-config.js com placeholders), o app
   mostra a tela de configuração pendente e pode ser usado em
   modo local. Com a configuração preenchida, o login passa a
   ser obrigatório e os dados sincronizam com a conta.
   ============================================================ */
(function () {
  'use strict';
  var cfg = window.NEXUS_SUPABASE_CONFIG || {};
  var configured = !!(cfg.url && cfg.anonKey &&
    cfg.url.indexOf('COLE_') === -1 && cfg.anonKey.indexOf('COLE_') === -1 &&
    /^https:\/\//.test(cfg.url));
  var MIN_PW = 8;
  var sb = null, user = null, syncTimer = null, applyingCloud = false;

  /* ---------- overlay / telas ---------- */
  var root = document.createElement('div');
  root.id = 'nx-auth';
  root.innerHTML =
    '<div class="nx-auth-card" role="dialog" aria-modal="true" aria-label="Acesso ao NEXUS">' +
    '<div class="nx-auth-logo"><div class="logo-symbol">✧</div><div><b>NEXUS</b><small>INTELLIGENCE PREMIUM</small></div></div>' +
    '<div id="nx-auth-body"></div></div>';
  document.body.appendChild(root);
  var body = root.querySelector('#nx-auth-body');

  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function show(html) { body.innerHTML = html; root.classList.add('show'); }
  function hide() { root.classList.remove('show'); }
  function msg(kind, text) {
    var m = body.querySelector('.nx-msg');
    if (m) { m.className = 'nx-msg ' + kind; m.textContent = text; }
  }
  function pwField(id, label, autocomplete) {
    return '<div class="nx-field"><label for="' + id + '">' + label + '</label>' +
      '<div class="nx-pw"><input id="' + id + '" type="password" autocomplete="' + autocomplete + '">' +
      '<button type="button" class="nx-eye" data-eye="' + id + '" aria-label="Mostrar ou ocultar senha">◉</button></div></div>';
  }
  function wireEyes(scope) {
    (scope || body).querySelectorAll('[data-eye]').forEach(function (b) {
      b.onclick = function () {
        var i = document.getElementById(b.getAttribute('data-eye'));
        if (i) i.type = i.type === 'password' ? 'text' : 'password';
      };
    });
  }
  function busy(btn, on, label) {
    if (!btn) return;
    btn.disabled = !!on;
    if (label) btn.textContent = label;
  }

  function screenSetup() {
    show('<h2>Quase lá</h2><p class="nx-sub">O NEXUS está aguardando a configuração do Supabase para ativar as contas de usuário. ' +
      'Faltam só dois valores no arquivo <b>supabase-config.js</b>:</p>' +
      '<ol class="nx-setup-steps"><li>Crie o projeto no Supabase e rode as migrations da pasta <code>supabase/migrations</code>.</li>' +
      '<li>Em <b>Project Settings → API</b>, copie a <code>Project URL</code> e a chave <code>anon public</code>.</li>' +
      '<li>Cole os dois valores em <code>supabase-config.js</code> e publique de novo.</li></ol>' +
      '<p class="nx-sub">Enquanto isso, você pode usar o aplicativo neste navegador, sem conta. Os dados ficam salvos só aqui.</p>' +
      '<button class="btn primary nx-auth-btn" id="nx-local">Usar em modo local (sem conta)</button>');
    body.querySelector('#nx-local').onclick = hide;
  }

  function screenLogin(prefillEmail) {
    show('<h2>Entrar</h2><p class="nx-sub">Use seu e-mail e sua senha para acessar seus relatórios.</p>' +
      '<div class="nx-msg" role="alert"></div>' +
      '<div class="nx-field"><label for="nx-email">E-MAIL</label><input id="nx-email" type="email" autocomplete="email" value="' + esc(prefillEmail || '') + '"></div>' +
      pwField('nx-pw', 'SENHA', 'current-password') +
      '<button class="btn primary nx-auth-btn" id="nx-login">Entrar</button>' +
      '<div class="nx-auth-links"><button class="nx-link" id="nx-go-signup">Criar conta</button>' +
      '<button class="nx-link" id="nx-go-forgot">Trocar senha pelo e-mail</button></div>' +
      '<p class="nx-sub">Não lembra a senha? Toque em “Trocar senha pelo e-mail”: enviamos um link e você cria uma senha nova, sem precisar da antiga.</p>');
    wireEyes();
    var btn = body.querySelector('#nx-login');
    function submit() { doLogin(btn); }
    btn.onclick = submit;
    body.querySelector('#nx-pw').onkeydown = function (e) { if (e.key === 'Enter') submit(); };
    body.querySelector('#nx-go-signup').onclick = function () { screenSignup(body.querySelector('#nx-email').value); };
    body.querySelector('#nx-go-forgot').onclick = function () { screenForgot(body.querySelector('#nx-email').value); };
    body.querySelector('#nx-email').focus();
  }

  function screenSignup(prefillEmail) {
    show('<h2>Criar conta</h2><p class="nx-sub">Só e-mail e senha. Você recebe um e-mail de confirmação para ativar a conta.</p>' +
      '<div class="nx-msg" role="alert"></div>' +
      '<div class="nx-field"><label for="nx-email">E-MAIL</label><input id="nx-email" type="email" autocomplete="email" value="' + esc(prefillEmail || '') + '"></div>' +
      pwField('nx-pw', 'SENHA (MÍNIMO ' + MIN_PW + ' CARACTERES)', 'new-password') +
      pwField('nx-pw2', 'CONFIRME A SENHA', 'new-password') +
      '<button class="btn primary nx-auth-btn" id="nx-signup">Criar conta</button>' +
      '<div class="nx-auth-links"><button class="nx-link" id="nx-go-login">Já tenho conta</button></div>');
    wireEyes();
    var btn = body.querySelector('#nx-signup');
    btn.onclick = function () { doSignup(btn); };
    body.querySelector('#nx-go-login').onclick = function () { screenLogin(body.querySelector('#nx-email').value); };
  }

  function screenForgot(prefillEmail) {
    show('<h2>Trocar senha pelo e-mail</h2><p class="nx-sub">Informe seu e-mail e enviaremos um link seguro. Por esse link você cria uma senha nova, sem precisar lembrar da senha antiga.</p>' +
      '<div class="nx-msg" role="alert"></div>' +
      '<div class="nx-field"><label for="nx-email">E-MAIL</label><input id="nx-email" type="email" autocomplete="email" value="' + esc(prefillEmail || '') + '"></div>' +
      '<button class="btn primary nx-auth-btn" id="nx-forgot">Enviar link para trocar a senha</button>' +
      '<div class="nx-auth-links"><button class="nx-link" id="nx-go-login">Voltar para entrar</button></div>');
    var btn = body.querySelector('#nx-forgot');
    btn.onclick = function () { doForgot(btn); };
    body.querySelector('#nx-go-login').onclick = function () { screenLogin(body.querySelector('#nx-email').value); };
  }

  function screenNewPassword() {
    show('<h2>Criar senha nova</h2><p class="nx-sub">Você chegou pelo link de recuperação. Defina sua nova senha.</p>' +
      '<div class="nx-msg" role="alert"></div>' +
      pwField('nx-pw', 'NOVA SENHA (MÍNIMO ' + MIN_PW + ' CARACTERES)', 'new-password') +
      pwField('nx-pw2', 'CONFIRME A NOVA SENHA', 'new-password') +
      '<button class="btn primary nx-auth-btn" id="nx-newpw">Salvar nova senha</button>');
    wireEyes();
    var btn = body.querySelector('#nx-newpw');
    btn.onclick = function () { doNewPassword(btn); };
  }

  /* ---------- ações de autenticação ---------- */
  function redirectUrl() { return window.location.origin + window.location.pathname; }
  function validEmail(v) { return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v); }

  function doLogin(btn) {
    var email = body.querySelector('#nx-email').value.trim();
    var pw = body.querySelector('#nx-pw').value;
    if (!validEmail(email) || !pw) return msg('err', 'Informe seu e-mail e sua senha.');
    busy(btn, true, 'Entrando…');
    sb.auth.signInWithPassword({ email: email, password: pw }).then(function (r) {
      busy(btn, false, 'Entrar');
      if (r.error) {
        // Mensagem genérica de propósito: nunca revelar se foi o e-mail ou a senha.
        if (/email not confirmed/i.test(r.error.message || ''))
          return msg('err', 'Sua conta ainda não foi confirmada. Abra o e-mail de confirmação que enviamos e tente de novo.');
        return msg('err', 'E-mail ou senha incorretos.');
      }
      // onAuthStateChange cuida de fechar a tela e sincronizar.
    }).catch(function () { busy(btn, false, 'Entrar'); msg('err', 'Não foi possível conectar. Verifique sua internet e tente de novo.'); });
  }

  function doSignup(btn) {
    var email = body.querySelector('#nx-email').value.trim();
    var pw = body.querySelector('#nx-pw').value;
    var pw2 = body.querySelector('#nx-pw2').value;
    if (!validEmail(email)) return msg('err', 'Informe um e-mail válido.');
    if (pw.length < MIN_PW) return msg('err', 'A senha precisa ter pelo menos ' + MIN_PW + ' caracteres.');
    if (pw !== pw2) return msg('err', 'As senhas não conferem. Digite a mesma senha nos dois campos.');
    busy(btn, true, 'Criando conta…');
    sb.auth.signUp({ email: email, password: pw, options: { emailRedirectTo: redirectUrl() } }).then(function (r) {
      busy(btn, false, 'Criar conta');
      if (r.error) {
        if (/already registered|already exists/i.test(r.error.message || ''))
          return msg('err', 'Este e-mail já tem conta no NEXUS AI. Toque em “Já tenho conta” para entrar, ou em “Esqueci minha senha” se não lembrar a senha.');
        if (/rate limit|too many|security purposes|after \d+ seconds/i.test(r.error.message || ''))
          return msg('err', 'Você tentou algumas vezes seguidas e o sistema pausou por segurança. Aguarde alguns minutos e tente de novo. Se você já criou a conta, é só confirmar o e-mail e entrar.');
        return msg('err', 'Não foi possível criar a conta agora. Tente de novo em alguns minutos.');
      }
      if (r.data && r.data.session) return; // confirmação desligada: já entra logado
      // Com confirmação por e-mail ligada, o Supabase não devolve erro para
      // e-mail já cadastrado: devolve um usuário sem identidades. Avisar a
      // pessoa em vez de fingir que uma conta nova foi criada.
      if (r.data && r.data.user && Array.isArray(r.data.user.identities) && r.data.user.identities.length === 0)
        return msg('err', 'Este e-mail já tem conta no NEXUS AI. Toque em “Já tenho conta” para entrar. Se ainda não confirmou, abra o link do e-mail de confirmação que enviamos.');
      msg('ok', 'Conta criada! Enviamos um e-mail de confirmação para ' + email + '. Abra o link do e-mail e depois entre com sua senha.');
    }).catch(function () { busy(btn, false, 'Criar conta'); msg('err', 'Não foi possível conectar. Verifique sua internet e tente de novo.'); });
  }

  function doForgot(btn) {
    var email = body.querySelector('#nx-email').value.trim();
    if (!validEmail(email)) return msg('err', 'Informe um e-mail válido.');
    busy(btn, true, 'Enviando…');
    sb.auth.resetPasswordForEmail(email, { redirectTo: redirectUrl() }).then(function () {
      busy(btn, false, 'Enviar link de recuperação');
      // Mesma mensagem exista a conta ou não (não revelar quem tem conta).
      msg('ok', 'Se esse e-mail tiver uma conta, enviamos as instruções de recuperação. Confira sua caixa de entrada e o spam.');
    }).catch(function () {
      busy(btn, false, 'Enviar link de recuperação');
      msg('ok', 'Se esse e-mail tiver uma conta, enviamos as instruções de recuperação. Confira sua caixa de entrada e o spam.');
    });
  }

  function doNewPassword(btn) {
    var pw = body.querySelector('#nx-pw').value;
    var pw2 = body.querySelector('#nx-pw2').value;
    if (pw.length < MIN_PW) return msg('err', 'A senha precisa ter pelo menos ' + MIN_PW + ' caracteres.');
    if (pw !== pw2) return msg('err', 'As senhas não conferem. Digite a mesma senha nos dois campos.');
    busy(btn, true, 'Salvando…');
    sb.auth.updateUser({ password: pw }).then(function (r) {
      busy(btn, false, 'Salvar nova senha');
      if (r.error) return msg('err', 'Não foi possível salvar a nova senha. O link pode ter expirado: peça um novo em “Esqueci minha senha”.');
      history.replaceState(null, '', redirectUrl());
      msg('ok', 'Senha alterada! Entrando…');
      setTimeout(hide, 700);
    }).catch(function () { busy(btn, false, 'Salvar nova senha'); msg('err', 'Não foi possível conectar. Tente de novo.'); });
  }

  /* ---------- painel da conta (Configurações + barra lateral) ---------- */
  function injectAccountPanel() {
    if (document.getElementById('nx-account-panel')) return;
    var settings = document.querySelector('#page-settings .subpage');
    if (!settings) return;
    var panel = document.createElement('div');
    panel.className = 'glass panel';
    panel.id = 'nx-account-panel';
    panel.innerHTML =
      '<h3 class="panel-title">Minha conta</h3>' +
      '<p class="nx-acct-mail" id="nx-acct-mail"></p>' +
      '<p id="nx-sync-status"></p>' +
      '<div class="nx-acct-grid">' +
      pwField('nx-cur-pw', 'SENHA ATUAL', 'current-password') +
      pwField('nx-new-pw', 'NOVA SENHA (MÍN. ' + MIN_PW + ')', 'new-password') +
      pwField('nx-new-pw2', 'CONFIRME A NOVA SENHA', 'new-password') +
      '</div>' +
      '<div class="nx-msg" role="alert"></div>' +
      '<button class="btn primary" id="nx-change-pw">Trocar senha</button> ' +
      '<button class="btn" id="nx-sync-now">Sincronizar agora</button> ' +
      '<button class="btn" id="nx-logout">Sair da conta</button>' +
      '<p class="nx-acct-mail">Não lembra a senha atual? Toque abaixo e enviamos um link para o seu e-mail. Por esse link você cria uma senha nova sem precisar da antiga.</p>' +
      '<button class="btn" id="nx-pw-email">Trocar senha pelo e-mail</button>';
    var list = document.getElementById('settingsList');
    settings.insertBefore(panel, list || settings.children[2] || null);
    wireEyes(panel);
    panel.querySelector('#nx-logout').onclick = function () {
      sb.auth.signOut().then(function () { user = null; screenLogin(''); });
    };
    panel.querySelector('#nx-sync-now').onclick = function () { pushCloud(true); };
    panel.querySelector('#nx-pw-email').onclick = function () {
      if (!user) return panelMsg(panel, 'err', 'Você precisa estar logado para trocar a senha.');
      var btn = panel.querySelector('#nx-pw-email');
      busy(btn, true, 'Enviando…');
      sb.auth.resetPasswordForEmail(user.email, { redirectTo: redirectUrl() }).then(function (r) {
        busy(btn, false, 'Trocar senha pelo e-mail');
        if (r.error) return panelMsg(panel, 'err', 'Não foi possível enviar agora. Aguarde alguns minutos e tente de novo.');
        panelMsg(panel, 'ok', 'Enviamos o link para ' + user.email + '. Abra o e-mail “Redefinir sua senha do NEXUS AI”, clique em “Criar senha nova” e defina a nova senha. Não precisa da senha antiga.');
      }).catch(function () { busy(btn, false, 'Trocar senha pelo e-mail'); panelMsg(panel, 'err', 'Não foi possível conectar. Tente de novo.'); });
    };
    panel.querySelector('#nx-change-pw').onclick = function () { doChangePassword(panel); };
    // Botão de sair visível na barra lateral, junto do usuário logado.
    var side = document.querySelector('.sidebar .user');
    if (side && !document.getElementById('nx-logout-side')) {
      var out = document.createElement('button');
      out.id = 'nx-logout-side';
      out.type = 'button';
      out.textContent = 'Sair';
      out.title = 'Sair da conta';
      out.onclick = function () {
        sb.auth.signOut().then(function () { user = null; screenLogin(''); });
      };
      side.appendChild(out);
    }
  }

  function panelMsg(panel, kind, text) {
    var m = panel.querySelector('.nx-msg');
    if (m) { m.className = 'nx-msg ' + kind; m.textContent = text; }
  }

  function doChangePassword(panel) {
    var cur = panel.querySelector('#nx-cur-pw').value;
    var pw = panel.querySelector('#nx-new-pw').value;
    var pw2 = panel.querySelector('#nx-new-pw2').value;
    if (!user) return panelMsg(panel, 'err', 'Você precisa estar logado para trocar a senha.');
    if (!cur) return panelMsg(panel, 'err', 'Informe sua senha atual.');
    if (pw.length < MIN_PW) return panelMsg(panel, 'err', 'A nova senha precisa ter pelo menos ' + MIN_PW + ' caracteres.');
    if (pw !== pw2) return panelMsg(panel, 'err', 'As senhas não conferem. Digite a mesma senha nos dois campos.');
    var btn = panel.querySelector('#nx-change-pw');
    busy(btn, true, 'Trocando…');
    // Reautenticação: confirma a senha atual antes de trocar.
    sb.auth.signInWithPassword({ email: user.email, password: cur }).then(function (r) {
      if (r.error) { busy(btn, false, 'Trocar senha'); return panelMsg(panel, 'err', 'Senha atual incorreta.'); }
      return sb.auth.updateUser({ password: pw }).then(function (r2) {
        busy(btn, false, 'Trocar senha');
        if (r2.error) return panelMsg(panel, 'err', 'Não foi possível trocar a senha agora. Tente de novo.');
        panel.querySelector('#nx-cur-pw').value = '';
        panel.querySelector('#nx-new-pw').value = '';
        panel.querySelector('#nx-new-pw2').value = '';
        panelMsg(panel, 'ok', 'Senha trocada com sucesso.');
      });
    }).catch(function () { busy(btn, false, 'Trocar senha'); panelMsg(panel, 'err', 'Não foi possível conectar. Tente de novo.'); });
  }

  function reflectUser() {
    var mail = document.getElementById('nx-acct-mail');
    if (mail) mail.textContent = user ? ('Logado como ' + user.email) : 'Você não está logado.';
    var side = document.querySelector('.sidebar .user');
    if (side && user) {
      var b = side.querySelector('b'), s = side.querySelector('small'), a = side.querySelector('.avatar');
      if (b) b.textContent = user.email.split('@')[0];
      if (s) s.textContent = user.email;
      if (a) a.textContent = user.email.charAt(0).toUpperCase();
    }
  }

  /* ---------- sincronização dos dados por usuário ----------
     Modelo pragmático: o estado local atual (nx_db4 + nx_cfg) é
     guardado como um JSON por usuário na tabela user_data, com RLS.
     A chave de IA (nx_llm) NUNCA é sincronizada.
     Conflito entre aparelhos: vale a última gravação (last-write-wins). */
  function localPayload() {
    function parse(k) { try { return JSON.parse(localStorage.getItem(k) || 'null'); } catch (e) { return null; } }
    return { db: parse('nx_db4'), cfg: parse('nx_cfg') };
  }
  function setSyncStatus(text) {
    var el = document.getElementById('nx-sync-status');
    if (el) el.textContent = text;
  }
  var pushBusy = false, pushAgain = false;
  function pushCloud(manual) {
    if (!sb || !user || applyingCloud) return;
    if (pushBusy) { pushAgain = true; return; }
    pushBusy = true;
    setSyncStatus('Sincronizando…');
    sb.from('user_data').upsert(
      { user_id: user.id, payload: localPayload(), updated_at: new Date().toISOString() },
      { onConflict: 'user_id' }
    ).then(function (r) {
      if (r.error) setSyncStatus('Não foi possível sincronizar agora. Seus dados continuam salvos neste navegador.');
      else setSyncStatus('Dados sincronizados com sua conta às ' + new Date().toLocaleTimeString('pt-BR') + '.');
    }).catch(function () { setSyncStatus('Sem conexão para sincronizar. Seus dados continuam salvos neste navegador.'); })
      .then(function () { pushBusy = false; if (pushAgain) { pushAgain = false; schedulePush(); } });
  }
  function schedulePush() {
    if (!user) return;
    clearTimeout(syncTimer);
    syncTimer = setTimeout(function () { pushCloud(false); }, 1500);
  }
  function pullCloud() {
    if (!sb || !user) return;
    setSyncStatus('Buscando seus dados na conta…');
    sb.from('user_data').select('payload,updated_at').eq('user_id', user.id).maybeSingle().then(function (r) {
      if (r.error) { setSyncStatus('Não foi possível buscar os dados da conta. Usando os dados deste navegador.'); return; }
      var cloud = r.data && r.data.payload;
      if (!cloud || (!cloud.db && !cloud.cfg)) { pushCloud(false); return; }
      var local = localPayload();
      if (JSON.stringify(cloud) === JSON.stringify(local)) { setSyncStatus('Dados da conta carregados.'); return; }
      // A conta é a fonte da verdade ao entrar: aplica e recarrega uma vez.
      if (sessionStorage.getItem('nx_cloud_applied') === user.id) { setSyncStatus('Dados da conta carregados.'); return; }
      applyingCloud = true;
      try {
        if (cloud.db) localStorage.setItem('nx_db4', JSON.stringify(cloud.db));
        if (cloud.cfg) localStorage.setItem('nx_cfg', JSON.stringify(cloud.cfg));
        sessionStorage.setItem('nx_cloud_applied', user.id);
      } catch (e) {}
      window.location.reload();
    }).catch(function () { setSyncStatus('Sem conexão para buscar os dados da conta.'); });
  }

  // Observa gravações locais relevantes para sincronizar (sem tocar na chave de IA).
  var origSetItem = Storage.prototype.setItem;
  Storage.prototype.setItem = function (k, v) {
    origSetItem.apply(this, arguments);
    if (!applyingCloud && (k === 'nx_db4' || k === 'nx_cfg')) schedulePush();
  };

  /* ---------- inicialização ---------- */
  if (!configured) { screenSetup(); return; }
  if (!window.supabase || !window.supabase.createClient) {
    show('<h2>Sem conexão</h2><p class="nx-sub">Não foi possível carregar o serviço de contas. Verifique sua internet e recarregue a página.</p>' +
      '<button class="btn primary nx-auth-btn" onclick="location.reload()">Recarregar</button>');
    return;
  }
  sb = window.supabase.createClient(cfg.url, cfg.anonKey);
  injectAccountPanel();

  var recovery = /type=recovery/.test(window.location.hash || '');
  sb.auth.onAuthStateChange(function (event, session) {
    user = session && session.user ? session.user : null;
    reflectUser();
    if (event === 'PASSWORD_RECOVERY' || (recovery && user)) { recovery = false; screenNewPassword(); return; }
    if (user) { hide(); if (event === 'SIGNED_IN' || event === 'INITIAL_SESSION') pullCloud(); }
    else if (event === 'SIGNED_OUT') screenLogin('');
  });
  sb.auth.getSession().then(function (r) {
    user = r.data && r.data.session ? r.data.session.user : null;
    reflectUser();
    if (recovery && user) screenNewPassword();
    else if (user) { hide(); pullCloud(); }
    else screenLogin('');
  }).catch(function () { screenLogin(''); });
})();
