// Sign-in, the account panel, and the Plus paywall. One <dialog>, re-rendered for each step.
// Shown only when accounts are switched on (keys set) or in a demo preview (?account=demo).
import type { Account } from '../account';
import { PLAN } from '../account/config';

type Pane = 'account' | 'paywall' | 'email' | 'code' | 'delete';

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const fmtDate = (t: number) => new Date(t).toLocaleDateString(undefined, { month: 'long', day: 'numeric', year: 'numeric' });

export class AccountUI {
  private dlg: HTMLDialogElement;
  private chip: HTMLButtonElement;
  private pane: Pane = 'account';
  /** Where to go after signing in (the paywall continues to checkout). */
  private after: Pane | 'buy' = 'account';
  private email = '';
  private price: string = PLAN.priceLabel;
  private busy = false;
  private err = '';

  constructor(private acct: Account, header: HTMLElement) {
    this.chip = document.createElement('button');
    this.chip.id = 'acct';
    this.chip.className = 'acct-chip';
    this.chip.type = 'button';
    this.chip.addEventListener('click', () => this.open(acct.access.state === 'expired' ? 'paywall' : 'account'));
    header.append(this.chip);
    this.dlg = document.createElement('dialog');
    this.dlg.id = 'acct-dlg';
    this.dlg.setAttribute('aria-labelledby', 'acct-h');
    document.body.append(this.dlg);
    this.dlg.addEventListener('click', (e) => {
      if (e.target === this.dlg) this.dlg.close();
      const b = (e.target as HTMLElement).closest<HTMLElement>('[data-act]');
      if (b) void this.act(b.dataset.act!);
    });
    this.dlg.addEventListener('submit', (e) => {
      e.preventDefault();
      void this.act(this.pane === 'email' ? 'send' : this.pane === 'code' ? 'verify' : this.pane === 'delete' ? 'delete-now' : '');
    });
    this.chip.hidden = !acct.enabled;
    acct.subscribe(() => this.renderChip());
    void acct.billing?.price().then((p) => p && (this.price = p)).catch(() => undefined);
  }

  private renderChip() {
    const a = this.acct;
    this.chip.hidden = !a.enabled;
    const label = a.label || (a.user ? 'Account' : 'Sign in');
    this.chip.textContent = label;
    this.chip.dataset.state = a.access.state;
    this.chip.setAttribute('aria-label', `Account: ${label}`);
    if (this.dlg.open && !this.busy) this.render();
  }

  open(p: Pane) {
    this.pane = p;
    this.err = '';
    this.render();
    if (!this.dlg.open) this.dlg.showModal();
  }

  /** Called when someone presses play after the 7 days. */
  paywall() {
    this.open('paywall');
  }

  private async act(a: string) {
    const acct = this.acct;
    const auth = acct.auth;
    const run = async (fn: () => Promise<void>) => {
      this.busy = true;
      this.err = '';
      this.render();
      try {
        await fn();
      } catch (e) {
        this.err = e instanceof Error ? e.message : String(e);
      }
      this.busy = false;
      this.render();
    };
    switch (a) {
      case 'close':
        return this.dlg.close();
      case 'signin':
        this.after = this.pane === 'paywall' ? 'buy' : 'account';
        return this.open('email');
      case 'restore-signin':
        this.after = 'account';
        return this.open('email');
      case 'send':
        this.email = (this.dlg.querySelector<HTMLInputElement>('#acct-email')?.value ?? '').trim();
        return run(async () => {
          await auth!.sendCode(this.email);
          this.pane = 'code';
        });
      case 'resend':
        return run(() => auth!.sendCode(this.email));
      case 'verify': {
        const code = this.dlg.querySelector<HTMLInputElement>('#acct-code')?.value ?? '';
        return run(async () => {
          await auth!.verifyCode(this.email, code);
          await acct.refresh();
          if (this.after === 'buy' && !acct.sub.active) await acct.buy();
          this.pane = acct.sub.active || this.after !== 'buy' ? 'account' : 'paywall';
        });
      }
      case 'google':
        return run(async () => {
          await auth!.signInWithGoogle();
          if (this.after === 'buy' && !acct.sub.active && acct.user) await acct.buy();
          this.pane = 'account';
        });
      case 'buy':
        if (!acct.user) {
          this.after = 'buy';
          return this.open('email');
        }
        return run(async () => {
          if (await acct.buy()) this.pane = 'account';
        });
      case 'paywall':
        return this.open('paywall');
      case 'account':
        return this.open('account');
      case 'restore':
        return run(async () => {
          await acct.restore();
          if (!acct.sub.active) this.err = 'No active Plus subscription was found for this account.';
        });
      case 'manage':
        if (acct.sub.manageUrl) window.open(acct.sub.manageUrl, '_blank', 'noopener');
        return;
      case 'signout':
        return run(() => acct.signOut());
      case 'delete':
        return this.open('delete');
      case 'delete-now':
        if ((this.dlg.querySelector<HTMLInputElement>('#acct-del')?.value ?? '').trim().toUpperCase() !== 'DELETE') {
          this.err = 'Type DELETE to confirm.';
          return this.render();
        }
        return run(async () => {
          await acct.deleteAccount();
          this.pane = 'account';
          this.err = '';
        });
    }
  }

  private render() {
    const a = this.acct;
    const s = a.access;
    const err = this.err ? `<p class="acct-err" role="alert">${esc(this.err)}</p>` : '';
    const dis = this.busy ? 'disabled' : '';
    const legal = `<p class="acct-legal"><a href="/terms" target="_blank">Terms</a> · <a href="/privacy" target="_blank">Privacy</a> · <a href="/delete-data" target="_blank">Delete account</a></p>`;
    const demo = a.demo ? '<p class="acct-demo">Demo mode: nothing is charged or sent. Add <code>?account=off</code> to the address to leave.</p>' : '';
    let h = '';
    if (this.pane === 'paywall') {
      const ended = s.state === 'expired';
      h = `<h3 id="acct-h">${ended ? 'Your 7 free days are up' : PLAN.name}</h3>
        <p class="acct-lead">${ended ? 'Keep listening with Ariosifi Plus.' : s.state === 'trial' ? `You have full access for ${s.daysLeft} more day${s.daysLeft === 1 ? '' : 's'}.` : 'Everything in Ariosifi, all year.'}</p>
        <p class="acct-price"><b>${esc(this.price)}</b> <span class="hint">less than a dollar a month</span></p>
        <ul class="acct-perks">
          <li>Every station, the map, Ambiance and the Mixer</li>
          <li>No ads, no commercials, ever</li>
          <li>Music and sounds made for working and focus, with no words to pull you out</li>
          <li>A fraction of what a music streaming subscription costs</li>
        </ul>
        ${err}
        <div class="acct-actions col">
          <button class="primary big" data-act="buy" ${dis}>${a.sub.active ? 'You have Plus' : `Subscribe for ${esc(this.price)}`}</button>
          ${a.user ? `<button data-act="restore" ${dis}>Restore purchase</button>` : `<button data-act="restore-signin" ${dis}>Already subscribed? Sign in</button>`}
          <button data-act="close" class="quiet">${ended ? 'Not now' : 'Close'}</button>
        </div>
        <p class="hint acct-small">Renews every year until you cancel. Cancel any time in ${a.billing?.kind === 'revenuecat-android' ? 'Google Play' : 'your account'}; you keep Plus until the year ends.</p>
        ${legal}${demo}`;
    } else if (this.pane === 'email') {
      h = `<h3 id="acct-h">Sign in or create an account</h3>
        <p class="hint">We'll email you a 6-digit code. No password needed.</p>
        <form class="acct-form"><label>Email <input id="acct-email" type="email" autocomplete="email" inputmode="email" required value="${esc(this.email)}" ${dis}></label>
        ${err}
        <div class="acct-actions col"><button class="primary" ${dis}>Email me a code</button>
        ${a.auth?.google ? `<button type="button" data-act="google" ${dis}>Continue with Google</button>` : ''}
        <button type="button" data-act="close" class="quiet">Cancel</button></div></form>${legal}${demo}`;
    } else if (this.pane === 'code') {
      h = `<h3 id="acct-h">Check your email</h3>
        <p class="hint">Enter the 6-digit code we sent to <b>${esc(this.email)}</b>.</p>
        <form class="acct-form"><label>Code <input id="acct-code" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]*" maxlength="6" required ${dis}></label>
        ${err}
        <div class="acct-actions col"><button class="primary" ${dis}>Sign in</button>
        <button type="button" data-act="resend" ${dis}>Send a new code</button>
        <button type="button" data-act="signin" class="quiet">Use a different email</button></div></form>${demo}`;
    } else if (this.pane === 'delete') {
      h = `<h3 id="acct-h">Delete your account?</h3>
        <p>This permanently deletes your Ariosifi account and what we store for it. It can't be undone.</p>
        ${a.sub.active ? `<p class="acct-warn">Deleting your account does <b>not</b> cancel your subscription. Cancel it first in ${a.sub.store === 'play_store' ? 'Google Play' : 'Manage subscription'}, or you may be charged again.</p>` : ''}
        <form class="acct-form"><label>Type DELETE to confirm <input id="acct-del" autocomplete="off" ${dis}></label>
        ${err}
        <div class="acct-actions"><button type="button" data-act="account">Cancel</button><button class="danger" ${dis}>Delete account</button></div></form>`;
    } else {
      const status =
        s.state === 'plus'
          ? `Ariosifi Plus${a.sub.expiresAt ? `, ${a.sub.willRenew ? 'renews' : 'ends'} ${fmtDate(a.sub.expiresAt)}` : ''}`
          : s.state === 'trial'
            ? `Free trial: full access until ${fmtDate(s.trialEndsAt)}`
            : s.state === 'expired'
              ? 'Your 7 free days are over'
              : 'Free';
      h = `<h3 id="acct-h">Account</h3>
        ${a.user ? `<p class="acct-email">${esc(a.user.email)}</p>` : '<p class="hint">Sign in to subscribe or to use Plus on another device.</p>'}
        <p class="acct-status" data-state="${s.state}">${esc(status)}</p>
        ${err}
        <div class="acct-actions col">
          ${s.state !== 'plus' ? `<button class="primary" data-act="paywall" ${dis}>Get Plus · ${esc(this.price)}</button>` : ''}
          ${a.user ? '' : `<button data-act="restore-signin" ${dis}>Sign in</button>`}
          ${a.sub.active && a.sub.manageUrl ? `<button data-act="manage" ${dis}>Manage subscription</button>` : ''}
          ${a.user ? `<button data-act="restore" ${dis}>Restore purchase</button><button data-act="signout" ${dis}>Sign out</button><button data-act="delete" class="danger-quiet" ${dis}>Delete account</button>` : ''}
          <button data-act="close" class="quiet">Close</button>
        </div>${legal}${demo}`;
    }
    this.dlg.innerHTML = h;
    this.dlg.querySelector<HTMLInputElement>('input')?.focus();
  }
}
