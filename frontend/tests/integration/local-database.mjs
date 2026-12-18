// The integration tests create and delete databases, so they only ever talk to this computer.
const LOCAL = new Set(['localhost', '127.0.0.1', '[::1]', '::1'])

/** The server the tests may use: TEST_DATABASE_SERVER (environment or .env.local), else DATABASE_URL. */
export function testDatabaseServer(env, envFile) {
  const line = (name) => envFile.match(new RegExp(`^${name}=["']?([^"'\\n]+)`, 'm'))?.[1]
  const address = env.TEST_DATABASE_SERVER ?? line('TEST_DATABASE_SERVER') ?? line('DATABASE_URL')
  const hosts = []
  try {
    const url = new URL(address)
    // ?host= and ?hostaddr= win over the name in the address.
    hosts.push(url.hostname, ...url.searchParams.getAll('host'), ...url.searchParams.getAll('hostaddr'))
  } catch {
    // Said below, without repeating the address: it carries a password.
  }
  if (!hosts.length || !hosts.every((host) => LOCAL.has(host)))
    throw new Error(
      `The integration tests only run on a database on this computer${hosts.length ? `, not on ${hosts.join(', ')}` : ''}. ` +
        'Set TEST_DATABASE_SERVER to a local one, in the environment or in frontend/.env.local.',
    )
  return address
}
