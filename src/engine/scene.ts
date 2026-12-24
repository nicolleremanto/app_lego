/** What stands on each stud. */
export enum Cls { Ground, Grass, Tree, Water, Road, Building }

export interface Building { /** main roof colour */ roof: number; wall: number; /** height in studs, exaggerated on wide views, before the relief slider */ height: number; pitched: boolean }

export interface Scene {
  n: number;
  cls: Uint8Array;
  /** LEGO colour id of the surface: ground, or roof on buildings */
  color: Int16Array;
  /** index in `buildings`, -1 elsewhere */
  inst: Int16Array;
  buildings: Building[];
  /** mean picture colour of each stud, Lab */
  lab: Float32Array;
  /** direction the shadows point to (radians, image axes), null if undetected */
  shadow: number | null;
}
