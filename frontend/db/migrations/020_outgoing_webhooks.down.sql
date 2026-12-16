drop trigger outgoing_lead on leads;
drop trigger outgoing_appointment on appointments;
drop trigger outgoing_call on calls;
drop function outgoing_lead();
drop function outgoing_appointment();
drop function outgoing_call();
drop function queue_outgoing(integer, text, integer);
drop table outgoing_events;
drop table outgoing_hooks;
