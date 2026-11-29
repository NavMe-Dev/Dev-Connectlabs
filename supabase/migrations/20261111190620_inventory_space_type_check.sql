-- ConnectLabs project mrlljcfrybwwhdcbouqr. Approved and applied.
-- Hosted migration version: 20261111190620. SQL unchanged from the reviewed draft.
-- Widen only Space Type validation. No row updates and no Category changes.
begin;
set local lock_timeout = '5s';

alter table public.spatial_spaces
  drop constraint spatial_spaces_type_check,
  add constraint spatial_spaces_type_check check (type in (
    -- Previously accepted legacy values, preserved exactly.
    'Private office',
    'Shared office',
    'Dedicated desk',
    'Hot desk zone',
    'Meeting room',
    'Conference room',
    'Coworking area',
    'Other',
    -- Lab: exact approved inventory spelling.
    'Core Lab',
    'Small Lab',
    'Medium Lab',
    'Flex Lab',
    'Shared Support Lab',
    'Large Lab',
    'Glass Wash / AutoClave',
    'Equipment',
    -- Office (also valid for Support / circulation).
    'Office',
    -- Common.
    'Lobby / Management',
    'Conference',
    'Cafe',
    'Wellness',
    'Phone',
    -- Support / circulation; Office is already included above.
    'Women',
    'Men',
    'AV / IT',
    'Electrical',
    'Elevator Lobby',
    'Corridor',
    'Mail',
    'Gas',
    'Shared Work Space',
    'Copy',
    'IT',
    'Collaboration',
    'Closet'
  ));

commit;
