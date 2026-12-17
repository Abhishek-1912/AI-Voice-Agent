// Whether the owner page needs two-step login. It always does, except on a developer's own computer, where
// ADMIN_SKIP_TWO_STEP=1 turns it off. The live website ignores the switch, so it cannot be left on by mistake.
export const needsTwoStep = (env: Record<string, string | undefined> = process.env) => env.NODE_ENV === 'production' || env.ADMIN_SKIP_TWO_STEP !== '1'
