import 'server-only'
import { betterAuth } from 'better-auth'
import { APIError, createAuthMiddleware } from 'better-auth/api'
import { twoFactor } from 'better-auth/plugins'
import { pool } from '@/lib/db'
import { sendMail } from '@/lib/mailer'
import { authOptions } from './auth-options'

const HOUR = 3600

export const auth = betterAuth({
  ...authOptions,
  database: pool,
  plugins: [twoFactor({ issuer: 'UpliftCalls' })],
  databaseHooks: {
    session: {
      create: {
        // Every way of signing in makes a session, so a disabled person is stopped here.
        before: async (session) => {
          const { rows } = await pool.query('select 1 from "user" where id = $1 and "disabledAt" is not null', [session.userId])
          if (rows.length) throw new APIError('FORBIDDEN', { message: 'This account is disabled. Please contact support.' })
        },
      },
    },
  },
  hooks: {
    before: createAuthMiddleware(async (ctx) => {
      // Whoever else knows the old password is signed out, whatever the request asks for.
      if (ctx.path === '/change-password') return { context: { body: { ...ctx.body, revokeOtherSessions: true } } }
      if (ctx.path === '/update-user' && ctx.body?.name !== undefined) {
        const name = typeof ctx.body.name === 'string' ? ctx.body.name.trim() : ''
        if (!name || name.length > 100) throw new APIError('BAD_REQUEST', { message: 'Write your name, in 100 letters or fewer.' })
        return { context: { body: { ...ctx.body, name } } }
      }
    }),
    after: createAuthMiddleware(async (ctx) => {
      // Turning two-step login on: sessions opened with the password alone are signed out.
      const { session, newSession } = ctx.context
      if (ctx.path === '/two-factor/verify-totp' && session && !session.user.twoFactorEnabled && newSession)
        await pool.query('delete from session where "userId" = $1 and token <> $2', [session.user.id, newSession.session.token])
    }),
  },
  emailAndPassword: {
    ...authOptions.emailAndPassword,
    requireEmailVerification: true,
    resetPasswordTokenExpiresIn: HOUR,
    // Whoever knew the old password is signed out.
    revokeSessionsOnPasswordReset: true,
    sendResetPassword: async ({ user, url }) => {
      await sendMail({
        to: user.email,
        subject: 'Reset your UpliftCalls password',
        text: `Open this link within one hour to choose a new password:\n\n${url}\n\nIf you did not ask for this, ignore this email.`,
      })
    },
  },
  emailVerification: {
    sendOnSignUp: true,
    sendOnSignIn: true,
    autoSignInAfterVerification: true,
    expiresIn: HOUR,
    sendVerificationEmail: async ({ user, url }) => {
      await sendMail({
        to: user.email,
        subject: 'Confirm your email for UpliftCalls',
        text: `Open this link within one hour to finish creating your account:\n\n${url}`,
      })
    },
  },
})
