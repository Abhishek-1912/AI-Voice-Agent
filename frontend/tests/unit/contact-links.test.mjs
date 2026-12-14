import assert from 'node:assert/strict'
import { test } from 'node:test'
import { calendarLink, internationalNumber, mayContact, telLink, whatsappLink } from '../../lib/contact-links.ts'

test('Indian numbers get the country code, however they were typed', () => {
  for (const phone of ['9876543210', '98765 43210', '098765-43210', '+91 98765 43210', '919876543210']) {
    assert.equal(internationalNumber(phone), '919876543210', phone)
  }
  assert.equal(internationalNumber('+14155550172'), '14155550172')
})

test('a hidden, missing or unclear number gets no link', () => {
  for (const phone of ['—', '', '98••• ••210', '12345', 'call me', '1234567890']) {
    assert.equal(internationalNumber(phone), null, phone)
    assert.equal(whatsappLink(phone, 'Hello'), null, phone)
    assert.equal(telLink(phone), null, phone)
  }
})

test('the WhatsApp link carries the written message, and the phone link the number', () => {
  assert.equal(whatsappLink('98765 43210', 'Hello Asha & team'), 'https://wa.me/919876543210?text=Hello%20Asha%20%26%20team')
  assert.equal(telLink('98765 43210'), 'tel:+919876543210')
})

test('the calendar link is a 30 minute event without the phone number', () => {
  const url = new URL(calendarLink({ name: 'Asha', business: 'City Clinic', startsAt: new Date('2026-12-15T11:30:00Z') }))
  assert.equal(url.origin + url.pathname, 'https://calendar.google.com/calendar/render')
  assert.equal(url.searchParams.get('action'), 'TEMPLATE')
  assert.equal(url.searchParams.get('text'), 'Appointment: Asha')
  assert.equal(url.searchParams.get('dates'), '20261215T113000Z/20261215T120000Z')
  assert.equal(url.searchParams.get('details'), 'Booked through City Clinic')
})

test('only a person who agreed, and did not ask to be left alone, gets contact buttons', () => {
  assert.equal(mayContact({ consent: 'Verified', stage: 'New' }), true)
  assert.equal(mayContact({ consent: 'Missing', stage: 'New' }), false)
  assert.equal(mayContact({ consent: 'Revoked', stage: 'New' }), false)
  assert.equal(mayContact({ consent: 'Verified', stage: 'Do Not Contact' }), false)
})
