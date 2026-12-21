import { createStore, registerStore } from '../../core/store';

export const GLIDE_EXPERIMENTS = 4;
export const GLIDE_EXPERIMENT_NAMES = ['ដូចបច្ចុប្បន្ន', 'គ្មានការរអិល', 'រអិលដោយប្លង់', 'រអិល + គូរឡើងវិញរាល់ frame'];
export const GLIDE_TICK_MS = 300;

export const glideExperimentState = createStore<{ mode: number; tick: number }>('glideExperimentState', { mode: 0, tick: 0 });
registerStore(glideExperimentState);

export function glideExperiment(): number {
    return glideExperimentState.mode;
}

export function setGlideExperiment(mode: number): void {
    glideExperimentState.mode = Number.isFinite(mode) && mode >= 0 && mode < GLIDE_EXPERIMENTS ? mode : 0;
}

export function runGlideTicks(): void {
    const until = performance.now() + GLIDE_TICK_MS;
    const tick = () => {
        glideExperimentState.tick = glideExperimentState.tick + 1;
        if (performance.now() < until) requestAnimationFrame(tick);
        else glideExperimentState.tick = 0;
    };
    requestAnimationFrame(tick);
}
