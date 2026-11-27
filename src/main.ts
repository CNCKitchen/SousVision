// SPDX-License-Identifier: AGPL-3.0-or-later
// ThermalCheck — Copyright (C) 2026 Stefan Hermann and contributors
import { mount } from 'svelte';
import App from './App.svelte';
import './app.css';
import { registerSW } from 'virtual:pwa-register';

// Offline support: the service worker caches the app shell; no user data ever goes through it.
registerSW({ immediate: true });

const app = mount(App, { target: document.getElementById('app')! });

export default app;
