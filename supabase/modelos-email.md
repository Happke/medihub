# Modelos de e-mail do Hub de Mediação (Supabase)

Onde colar: https://supabase.com/dashboard/project/cfcglrpxkdfxhhlkczkt/auth/templates

Para cada aba abaixo (Confirm signup, Reset password, Magic link, Change email address, Invite user):
1. Apague o que estiver em **Subject** e cole o assunto.
2. Apague o que estiver em **Message body** (corpo) e cole o texto.
3. Clique em **Save**.

Os endereços aparecem como texto, sem estar "clicáveis", para não cair no filtro de lixo eletrônico.
(Alguns programas de e-mail, como o Gmail, ainda podem transformar o texto em link sozinhos; isso é do programa, não do e-mail.)

---

## 1. Confirm signup (confirmar cadastro)

**Assunto:**
```
[MEDIHUB] Confirme seu cadastro
```

**Corpo:**
```html
<p>Olá!</p>
<p>Recebemos um pedido de cadastro no <strong>Hub de Mediação</strong> com este e-mail.</p>
<p>Para confirmar, <strong>copie o endereço abaixo e cole na barra de endereços do seu navegador</strong>:</p>
<p style="font-family:monospace;font-size:13px;background:#f4f6f9;padding:10px;border:1px solid #d6dde5;word-break:break-all">{{ .ConfirmationURL }}</p>
<p>Se não foi você que pediu, apenas ignore esta mensagem.</p>
<p>Hub de Mediação</p>
```

---

## 2. Reset password (nova senha)

**Assunto:**
```
[MEDIHUB] Criar nova senha
```

**Corpo:**
```html
<p>Olá!</p>
<p>Recebemos um pedido para criar uma nova senha no <strong>Hub de Mediação</strong>.</p>
<p>Para continuar, <strong>copie o endereço abaixo e cole na barra de endereços do seu navegador</strong>:</p>
<p style="font-family:monospace;font-size:13px;background:#f4f6f9;padding:10px;border:1px solid #d6dde5;word-break:break-all">{{ .ConfirmationURL }}</p>
<p>Se não foi você que pediu, apenas ignore esta mensagem: sua senha atual continua valendo.</p>
<p>Hub de Mediação</p>
```

---

## 3. Magic link (entrar sem senha)

**Assunto:**
```
[MEDIHUB] Seu acesso ao Hub
```

**Corpo:**
```html
<p>Olá!</p>
<p>Para entrar no <strong>Hub de Mediação</strong>, <strong>copie o endereço abaixo e cole na barra de endereços do seu navegador</strong>:</p>
<p style="font-family:monospace;font-size:13px;background:#f4f6f9;padding:10px;border:1px solid #d6dde5;word-break:break-all">{{ .ConfirmationURL }}</p>
<p>Se não foi você que pediu, apenas ignore esta mensagem.</p>
<p>Hub de Mediação</p>
```

---

## 4. Change email address (trocar e-mail)

**Assunto:**
```
[MEDIHUB] Confirme a troca de e-mail
```

**Corpo:**
```html
<p>Olá!</p>
<p>Recebemos um pedido para trocar o e-mail da sua conta no <strong>Hub de Mediação</strong> de {{ .Email }} para {{ .NewEmail }}.</p>
<p>Para confirmar, <strong>copie o endereço abaixo e cole na barra de endereços do seu navegador</strong>:</p>
<p style="font-family:monospace;font-size:13px;background:#f4f6f9;padding:10px;border:1px solid #d6dde5;word-break:break-all">{{ .ConfirmationURL }}</p>
<p>Se não foi você que pediu, apenas ignore esta mensagem.</p>
<p>Hub de Mediação</p>
```

---

## 5. Invite user (convite)

**Assunto:**
```
[MEDIHUB] Você foi convidado para o Hub de Mediação
```

**Corpo:**
```html
<p>Olá!</p>
<p>Você foi convidado para usar o <strong>Hub de Mediação</strong>.</p>
<p>Para aceitar, <strong>copie o endereço abaixo e cole na barra de endereços do seu navegador</strong>:</p>
<p style="font-family:monospace;font-size:13px;background:#f4f6f9;padding:10px;border:1px solid #d6dde5;word-break:break-all">{{ .ConfirmationURL }}</p>
<p>Hub de Mediação</p>
```
