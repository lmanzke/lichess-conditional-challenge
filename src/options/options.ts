import { createApp } from 'vue';
import './theme.css';
import App from './App.vue';
import { i18n } from '@/i18n';
import { ProfileStore } from '@/challenge/profile-store';

createApp(App, { store: ProfileStore.chrome() }).use(i18n).mount('#app');
