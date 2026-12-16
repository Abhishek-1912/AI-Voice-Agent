// Pure, so tests can load it with plain Node. Which web addresses a business may send its data to: the public
// internet only, so nobody can point the website at this machine or its private network.
import { BlockList, isIP } from 'node:net'

const private4 = new BlockList()
for (const [net, bits] of [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12],
  ['192.0.0.0', 24], ['192.0.2.0', 24], ['192.88.99.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15],
  ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 3],
] as const)
  private4.addSubnet(net, bits, 'ipv4')

// For IPv6 only ordinary global addresses are public. That leaves out ::1, mapped IPv4, fc00::/7 and the rest.
const global6 = new BlockList()
global6.addSubnet('2000::', 3, 'ipv6')
const special6 = new BlockList()
special6.addSubnet('2001::', 23, 'ipv6')
special6.addSubnet('2001:db8::', 32, 'ipv6')
special6.addSubnet('2002::', 16, 'ipv6')

export function isPublicIp(ip: string) {
  const family = isIP(ip)
  if (family === 4) return !private4.check(ip, 'ipv4')
  return family === 6 && global6.check(ip, 'ipv6') && !special6.check(ip, 'ipv6')
}

/** What is wrong with this address, or null. A name is checked again, against what it points to, when sending. */
export function hookUrlProblem(raw: string, allowLocal = false) {
  let url: URL
  try {
    url = new URL(raw)
  } catch {
    return 'Enter a full web address, starting with https://'
  }
  if (raw.length > 1000) return 'The address is too long.'
  if (url.username || url.password) return 'The address must not contain a user name or password.'
  if (allowLocal && url.hostname === '127.0.0.1') return null
  if (url.protocol !== 'https:') return 'The address must start with https://'
  const host = url.hostname.replace(/^\[|\]$/g, '')
  if (isIP(host) ? !isPublicIp(host) : !host.includes('.') || /\.(local|localhost|internal|home\.arpa)\.?$/.test(host))
    return 'Use a public address. Addresses on this computer or a private network are not allowed.'
  return null
}
