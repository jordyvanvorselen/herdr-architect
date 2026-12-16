# What data

The question: **which stored data does this plan add, change or remove?**

Tables with their columns (`sql-table`), or keys and files drawn as stores.

## Use it when

- A table, column, index, key layout or file format changes.
- A migration needs the person's eye: a rename, a backfill, a column that
  becomes required.

## Don't use it for

- Data that does not change. Unchanged tables appear only when a new table
  points at them.
- Every column. Show the columns the plan adds, changes or relies on; leave
  out the rest of a wide table.

## Template

```d2
direction: right
newtable: <table_name> {
  shape: sql-table
  class: new
  id: uuid {constraint: primary-key}
  <column>: <type>
  <owner>_id: uuid {constraint: foreign-key}
}
existing: <existing_table> {
  shape: sql-table
  id: uuid {constraint: primary-key}
  <changed_column>: <type> {constraint: new}
}
newtable.<owner>_id -> existing.id: belongs to {class: new}
```

- A table is one shape for the budget; its columns are not shapes.
- Mark a whole table with a status class (`class: new` or `class: removed`).
- Mark one column in a table that otherwise stays with a constraint:
  `{constraint: new}`, `{constraint: removed}`, or together with a key
  `{constraint: [foreign-key; new]}`. The word shows in the table's right-hand
  column, where the person reads it with the column.
- Foreign keys are connections, so they need a label: "belongs to",
  "references".
- Use the same id as in the other views (`jobs` here and in `What changes`),
  so a step's `touches` highlights it everywhere.

## A good example

```d2
direction: right
jobs: export_jobs {
  shape: sql-table
  class: new
  id: uuid {constraint: primary-key}
  account_id: uuid {constraint: foreign-key}
  status: text
  attempts: int
  file_key: text
}
accounts: {
  shape: sql-table
  id: uuid {constraint: primary-key}
  owner_email: text
  export_limit: int {constraint: new}
}
jobs.account_id -> accounts.id: belongs to {class: new}
```

Why it works: one new table, one new column on an existing table, and the
link between them. Column names and types are exactly what the migration will
create.

## A bad example

```d2
direction: right
data: Data model {
  orders: Orders {class: store}
  jobs: Jobs {class: store}
  users: Users {class: store}
  products: Products {class: store}
}
data.jobs -> data.orders: has
data.orders -> data.users: has
data.orders -> data.products: has
```

What is wrong: no columns, so the person can't review the migration. Three of
the four tables don't change and carry no status. "has" is not a verb phrase
that tells which side holds the key.

## Mistakes agents make

- Drawing tables as `store` cylinders. Use `sql-table` so columns and keys show.
- Copying the whole schema. Only changed tables, plus the ones they point at.
- Forgetting the migration path. If existing rows need a backfill, say so in a
  step, and put the risk (locking, duration) in Risks.
- Giving a table a kind class (`store`). `sql-table` already says what it is;
  a table takes a status class only.
