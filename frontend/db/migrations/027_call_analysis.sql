-- What the model made of a call: what the caller wanted, how they felt and how well the AI did. A guess, not a fact.
alter table calls
  add column intent text check (intent in ('Booking', 'Enquiry', 'Complaint', 'Not interested', 'Other')),
  add column sentiment text check (sentiment in ('Positive', 'Neutral', 'Negative')),
  add column quality_score integer check (quality_score between 0 and 100);
