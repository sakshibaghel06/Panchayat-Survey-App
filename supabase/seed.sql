-- Development seed data only. Run after creating an admin auth user and profile.
-- Insert test questions.
insert into public.questions (sort_order, text, type, option_1, option_2, option_3, option_4)
values
  (1, 'What is the resident''s primary source of drinking water?', 'multiple_choice', 'Tap/standpipe', 'Hand pump', 'Well', 'Other'),
  (2, 'Please describe any sanitation issues in the household.', 'text', null, null, null, null),
  (3, 'How satisfied are you with the local road conditions?', 'multiple_choice', 'Very satisfied', 'Satisfied', 'Unsatisfied', 'Very unsatisfied')
on conflict do nothing;
