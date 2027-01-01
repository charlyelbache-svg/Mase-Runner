/**
 * Rutas del zombi. Los archivos FBX no se incluyen en el parche: cópialos
 * manualmente a assets/zombie/ con los nombres indicados en el README del ZIP.
 * El tanque se coloca en assets/zombie_tank/Tank_Zombie.fbx.
 * Running.fbx se comparte desde assets/ y no debe duplicarse.
 */
export function makeZombieAssetPaths(assetBase = './assets/') {
  const base = String(assetBase || './assets/');
  const root = base.endsWith('/') ? base : `${base}/`;
  const zombie = `${root}zombie/`;
  return Object.freeze({
    model: `${zombie}Zombie_Model.fbx`,
    // FBX T-Pose del enemigo tanque descargado de Mixamo.
    tankModel: `${root}zombie_tank/Tank_Zombie.fbx`,
    idle: `${zombie}Zombie_Idle.fbx`,
    running: `${root}Running.fbx`,
    walkTurnLeft: `${zombie}Zombie_Walk_Turn_Left.fbx`,
    attack: `${zombie}Zombie_Attack.fbx`,
    dying: `${zombie}Zombie_Dying.fbx`
  });
}
