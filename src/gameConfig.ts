export interface PlaygroundSchemaField {
  name: string;
  type: 'number' | 'string' | 'boolean';
  label: string;
  default: number | string | boolean;
  min?: number;
  max?: number;
  step?: number;
}

export interface PlaygroundConfig {
  schema: PlaygroundSchemaField[];
  values: Record<string, number | string | boolean>;
}

export const PLAYGROUND_CONFIG: PlaygroundConfig = {
  schema: [
    {
      name: 'tournamentRounds',
      type: 'number',
      label: 'Tournament Rounds',
      default: 3,
      min: 1,
      max: 10,
      step: 1,
    },
    {
      name: 'policeCatchPoints',
      type: 'number',
      label: 'Police Catch LC Points',
      default: 5,
      min: 1,
      max: 10,
      step: 1,
    },
    {
      name: 'dongaEscapePoints',
      type: 'number',
      label: 'Donga Escape LC Points',
      default: 5,
      min: 1,
      max: 10,
      step: 1,
    },
    {
      name: 'royalSafePoints',
      type: 'number',
      label: 'Royal Safe LC Points',
      default: 3,
      min: 1,
      max: 10,
      step: 1,
    },
    {
      name: 'unfoldSpeed',
      type: 'number',
      label: 'Chit Unfold Speed',
      default: 3.2,
      min: 1.0,
      max: 6.0,
      step: 0.2,
    },
    {
      name: 'defaultMusicVolume',
      type: 'number',
      label: 'Default Music Volume',
      default: 0.2,
      min: 0,
      max: 1,
      step: 0.1,
    },
  ],
  values: {
    tournamentRounds: 3,
    policeCatchPoints: 5,
    dongaEscapePoints: 5,
    royalSafePoints: 3,
    unfoldSpeed: 3.2,
    defaultMusicVolume: 0.2,
  },
};
