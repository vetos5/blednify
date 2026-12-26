// App entry. Android Auto support must load before the router: when the car starts the app, React runs
// headless (no screen), so nothing under src/app is rendered, but requests from the car still need a listener.
import { perfMark } from './src/core/perf-mark';
import './src/core/auto';
// Metro inlines requires (metro.config.js), so a module loads where it is first used. The engine restores the saved
// song for the mini player when it loads and must have done so before the first screen draws.
import './src/core/player/engine';
import './modules/widget';
import 'expo-router/entry';

perfMark('bundle-evaluated');
