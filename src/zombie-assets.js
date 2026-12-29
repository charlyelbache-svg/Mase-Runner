/**
 * Centraliza las rutas de los FBX del zombi.
 *
 * IMPORTANTE:
 * - Running.fbx se comparte con Swat y permanece en assets/Running.fbx.
 * - Los demás archivos del zombi van dentro de assets/zombie/.
 * - Este módulo solo define las rutas; no descarga ni carga modelos por sí solo.
 */
export function makeZombieAssetPaths(assetBase = './assets/') {
  const base = String(assetBase || './assets/');
  const root = base.endsWith('/') ? base : `${base}/`;
  const zombie = `${root}zombie/`;

  return Object.freeze({
    model: `${zombie}Zombie_Model.fbx`,
    idle: `${zombie}Zombie_Idle.fbx`,
    running: `${root}Running.fbx`,
    walkTurnLeft: `${zombie}Zombie_Walk_Turn_Left.fbx`,
    attack: `${zombie}Zombie_Attack.fbx`,
    dying: `${zombie}Zombie_Dying.fbx`
  });
}
