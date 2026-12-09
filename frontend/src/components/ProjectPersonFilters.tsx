type Option = { id: number; name: string }

export type ProjectPersonFilterProps = {
  clients: Option[]
  people: Option[]
  client: number | null
  assigneeId: number | null
  onClient: (id: number | null) => void
  onPerson: (id: number | null) => void
}

export function ProjectPersonFilters({ clients, people, client, assigneeId, onClient, onPerson }: ProjectPersonFilterProps) {
  return <>
    <label>Project <select aria-label="Filter by project" value={client ?? ''} onChange={e => onClient(e.target.value ? Number(e.target.value) : null)}>
      <option value="">All projects</option>{clients.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
    <label>Person <select aria-label="Filter by person" value={assigneeId ?? ''} onChange={e => onPerson(e.target.value ? Number(e.target.value) : null)}>
      <option value="">All people</option>{people.map(person => <option key={person.id} value={person.id}>{person.name}</option>)}</select></label>
  </>
}
