import '@fontsource-variable/inter';
import './app.css';
import { mount } from 'svelte';
import App from './App.svelte';

if (new URLSearchParams(location.search).get('view') === 'widget') document.documentElement.classList.add('widget');

const app = mount(App, { target: document.getElementById('app')! });
export default app;
