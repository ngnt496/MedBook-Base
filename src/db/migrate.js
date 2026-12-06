const { pool } = require("./pool");

async function migrate() {
  await pool.query(`
    create table if not exists patients (
      id serial primary key,
      name varchar(150) not null,
      phone varchar(30) not null
    );

    create table if not exists users (
      id serial primary key,
      name varchar(150) not null,
      email varchar(150) unique not null,
      demo_password varchar(80) not null default 'demo123',
      role varchar(20) not null check (role in ('patient', 'staff')),
      patient_id integer references patients(id)
    );

    alter table users add column if not exists demo_password varchar(80) not null default 'demo123';

    create table if not exists specializations (
      id serial primary key,
      name varchar(120) unique not null
    );

    create table if not exists doctors (
      id serial primary key,
      name varchar(150) not null,
      title varchar(150) not null,
      room varchar(50) not null,
      specialization_id integer not null references specializations(id)
    );

    create table if not exists slots (
      id serial primary key,
      doctor_id integer not null references doctors(id),
      date date not null,
      start_time time not null,
      end_time time not null,
      status varchar(20) not null default 'available' check (status in ('available', 'booked'))
    );

    create table if not exists appointments (
      id serial primary key,
      patient_id integer not null references patients(id),
      slot_id integer not null references slots(id),
      status varchar(20) not null default 'booked' check (status in ('booked', 'confirmed', 'cancelled')),
      type varchar(20) not null default 'in_person' check (type in ('in_person', 'online')),
      created_at timestamptz not null default now()
    );

    create unique index if not exists one_active_appointment_per_slot
      on appointments(slot_id)
      where status in ('booked', 'confirmed');

    create table if not exists waiting_list_entries (
      id serial primary key,
      patient_id integer not null references patients(id),
      specialization_id integer not null references specializations(id),
      doctor_id integer references doctors(id),
      visit_mode varchar(20) not null check (visit_mode in ('in_person', 'online')),
      preferred_date_from date not null,
      preferred_date_to date not null,
      preferred_period varchar(20) default 'any' check (preferred_period in ('morning', 'afternoon', 'evening', 'any')),
      priority_level smallint not null default 0,
      status varchar(20) not null default 'active' check (status in ('active', 'matched', 'cancelled', 'expired')),
      created_at timestamptz not null default now(),
      updated_at timestamptz not null default now(),
      check (preferred_date_to >= preferred_date_from)
    );

    create table if not exists slot_offers (
      id serial primary key,
      slot_id integer not null references slots(id),
      waiting_list_entry_id integer not null references waiting_list_entries(id),
      patient_id integer not null references patients(id),
      batch_no integer not null default 1,
      status varchar(20) not null default 'pending' check (status in ('pending', 'accepted', 'declined', 'expired', 'superseded')),
      offered_at timestamptz not null default now(),
      expires_at timestamptz not null,
      responded_at timestamptz,
      created_appointment_id integer references appointments(id)
    );
  `);
}

if (require.main === module) {
  migrate()
    .then(() => pool.end())
    .catch((error) => {
      console.error(error);
      pool.end().finally(() => process.exit(1));
    });
}

module.exports = { migrate };
