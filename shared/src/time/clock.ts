/** Business time: reservation deadlines, journeys and simulation scheduling. */
export interface Clock {
  now(): Date;
}
