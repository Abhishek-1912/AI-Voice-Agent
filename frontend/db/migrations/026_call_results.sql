-- What came of a call, chosen from a fixed list. The free-text outcome stays as it was.
alter table calls add column outcome_code text
  check (outcome_code in ('Interested', 'Not interested', 'Call back', 'Booked', 'Wrong number', 'No answer'));
