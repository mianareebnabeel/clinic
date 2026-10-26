import { useEffect, useMemo, useRef, useState } from 'react'
import './App.css'

type Medicine = {
  id: string
  code: string
  name: string
  price: number
  form: string
}

type Patient = {
  id: string
  name: string
  age: string
  gender: string
  contact: string
  address: string
  date: string
  followup: string
  lastComplaint: string
  history: string
}

type FollowUpItem = {
  id: string
  patientId: string
  date: string
  note: string
  status: 'pending' | 'done'
}

type ClinicalNote = {
  id: string
  patientId: string
  date: string
  title: string
  body: string
}

type Appointment = {
  id: string
  patientId: string
  date: string
  time: string
  reason: string
  status: 'scheduled' | 'done' | 'cancelled'
}

type PrescriptionMedicine = {
  id: string
  medicineId: string
  medicineName: string
  potency: string
  dose: string
  frequency: string
  timing: string
  price: number
  medForm: string
}

type Prescription = {
  id: string
  patientId: string
  createdAt: string
  date: string
  complaint: string
  symptoms: string
  history: string
  diagnosis: string
  medicines: PrescriptionMedicine[]
  instructions: string
  followup: string
  consultFee: number
  showPrice: boolean
  hideNames: boolean
  vitals: {
    bp: string
    pulse: string
    temp: string
    weight: string
    spo2: string
  }
}

type Payment = {
  id: string
  patientId: string
  date: string
  amount: number
  note: string
}

type DietChart = {
  id: string
  patientId: string
  date: string
  title: string
  details: string
}

type BPReading = {
  id: string
  patientId: string
  date: string
  time: string
  value: string
  note: string
}

type SugarReading = {
  id: string
  patientId: string
  date: string
  time: string
  value: string
  context: string
}

type ClinicData = {
  patients: Patient[]
  prescriptions: Prescription[]
  medicines: Medicine[]
  payments: Payment[]
  dietCharts: DietChart[]
  bpReadings: BPReading[]
  sugarReadings: SugarReading[]
  followUps: FollowUpItem[]
  notes: ClinicalNote[]
  appointments: Appointment[]
}

type DraftPrescription = {
  patientId: string
  date: string
  complaint: string
  symptoms: string
  history: string
  diagnosis: string
  medicines: PrescriptionMedicine[]
  instructions: string
  followup: string
  consultFee: number
  showPrice: boolean
  hideNames: boolean
  vitals: {
    bp: string
    pulse: string
    temp: string
    weight: string
    spo2: string
  }
}

const STORAGE_KEY = 'naseemClinicData_v1'

const DEFAULT_MEDICINES = [
  'Aconitum Napellus',
  'Antimonium Crudum',
  'Antimonium Tartaricum',
  'Apis Mellifica',
  'Argentum Nitricum',
  'Arnica Montana',
  'Arsenicum Album',
  'Belladonna',
  'Bryonia Alba',
  'Calcarea Carbonica',
  'Calcarea Phosphorica',
  'Camphora',
  'Cantharis',
  'Carbo Vegetabilis',
  'Causticum',
  'Chamomilla',
  'China Officinalis',
  'Cina',
  'Cocculus Indicus',
  'Colocynthis',
  'Drosera Rotundifolia',
  'Dulcamara',
  'Euphrasia Officinalis',
  'Ferrum Phosphoricum',
  'Gelsemium Sempervirens',
  'Graphites',
  'Hepar Sulphuris',
  'Hypericum Perforatum',
  'Ignatia Amara',
  'Ipecacuanha',
  'Kali Bichromicum',
  'Kali Carbonicum',
  'Kali Muriaticum',
  'Lachesis Mutus',
  'Ledum Palustre',
  'Lycopodium Clavatum',
  'Magnesia Phosphorica',
  'Mercurius Solubilis',
  'Natrum Muriaticum',
  'Natrum Phosphoricum',
  'Nitricum Acidum',
  'Nux Vomica',
  'Petroleum',
  'Phosphorus',
  'Phytolacca Decandra',
  'Podophyllum Peltatum',
  'Pulsatilla Nigricans',
  'Rhus Toxicodendron',
  'Ruta Graveolens',
  'Sabina',
  'Secale Cornutum',
  'Sepia Officinalis',
  'Silicea Terra',
  'Spongia Tosta',
  'Staphysagria',
  'Sulphur',
  'Symphytum Officinale',
  'Tabacum',
  'Thuja Occidentalis',
  'Urtica Urens',
  'Veratrum Album',
  'Zincum Metallicum',
]

const currency = new Intl.NumberFormat('en-PK', {
  style: 'currency',
  currency: 'PKR',
  maximumFractionDigits: 0,
})

const emptyDraft = (): DraftPrescription => ({
  patientId: '',
  date: new Date().toISOString().slice(0, 10),
  complaint: '',
  symptoms: '',
  history: '',
  diagnosis: '',
  medicines: [],
  instructions: 'Take as directed. Continue for 7-10 days.',
  followup: '7 days',
  consultFee: 1500,
  showPrice: true,
  hideNames: false,
  vitals: {
    bp: '',
    pulse: '',
    temp: '',
    weight: '',
    spo2: '',
  },
})

function makeId(prefix: string) {
  return `${prefix}_${Math.random().toString(36).slice(2, 10)}${Date.now().toString(36)}`
}

function normalizeMedicine(m: Medicine | string): Medicine {
  if (typeof m === 'string') {
    return { id: makeId('med'), code: `NAH/${String(Math.floor(Math.random() * 9000) + 1000)}`, name: m, price: 0, form: 'Drops' }
  }

  return {
    id: m.id || makeId('med'),
    code: m.code || `NAH/${String(Math.floor(Math.random() * 9000) + 1000)}`,
    name: m.name,
    price: Number(m.price) || 0,
    form: m.form || 'Drops',
  }
}

function readClinicData(): ClinicData {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) {
      return seedClinicData()
    }

    const parsed = JSON.parse(raw) as Partial<ClinicData>
    const medicines = (parsed.medicines ?? DEFAULT_MEDICINES).map(normalizeMedicine)
    return {
      patients: parsed.patients ?? [],
      prescriptions: parsed.prescriptions ?? [],
      medicines,
      payments: parsed.payments ?? [],
      dietCharts: parsed.dietCharts ?? [],
      bpReadings: parsed.bpReadings ?? [],
      sugarReadings: parsed.sugarReadings ?? [],
      followUps: parsed.followUps ?? [],
      notes: parsed.notes ?? [],
      appointments: parsed.appointments ?? [],
    }
  } catch {
    return seedClinicData()
  }
}

function seedClinicData(): ClinicData {
  const medicines = DEFAULT_MEDICINES.map((name, index) => ({
    id: `med_${index + 1}`,
    code: `NAH/${String(index + 101)}`,
    name,
    form: 'Drops',
    price: 0,
  }))

  const patientId = makeId('pat')
  const patient: Patient = {
    id: patientId,
    name: 'Test Patient',
    age: '32',
    gender: 'Female',
    contact: '03001234567',
    address: 'Lahore',
    date: new Date().toISOString().slice(0, 10),
    followup: '7 days',
    lastComplaint: 'Headache',
    history: 'No major illness.',
  }

  const followUp: FollowUpItem = {
    id: makeId('fup'),
    patientId,
    date: new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10),
    note: 'Review headache symptoms',
    status: 'pending',
  }

  const note: ClinicalNote = {
    id: makeId('note'),
    patientId,
    date: new Date().toISOString().slice(0, 10),
    title: 'Initial assessment',
    body: 'Patient reports intermittent headaches with mild irritability. Continue observation and review in one week.',
  }

  const appointment: Appointment = {
    id: makeId('apt'),
    patientId,
    date: new Date(Date.now() + 3 * 86400000).toISOString().slice(0, 10),
    time: '10:30 AM',
    reason: 'Follow-up review',
    status: 'scheduled',
  }

  const prescription: Prescription = {
    id: makeId('rx'),
    patientId,
    createdAt: new Date().toISOString(),
    date: new Date().toISOString().slice(0, 10),
    complaint: 'Headache',
    symptoms: 'Mild occipital pain and irritability.',
    history: 'No past treatment history.',
    diagnosis: 'Acute tension headache.',
    medicines: [
      {
        id: makeId('rxmed'),
        medicineId: medicines[0].id,
        medicineName: medicines[0].name,
        potency: '30C',
        dose: '5 drops',
        frequency: 'BD',
        timing: 'After meals',
        price: 80,
        medForm: 'Drops',
      },
    ],
    instructions: 'Take as directed, maintain hydration and rest.',
    followup: '7 days',
    consultFee: 1500,
    showPrice: true,
    hideNames: false,
    vitals: { bp: '120/80', pulse: '76', temp: '98.6', weight: '58', spo2: '98%' },
  }

  const dietChart: DietChart = {
    id: makeId('diet'),
    patientId: patientId,
    date: new Date().toISOString().slice(0, 10),
    title: 'General wellness diet',
    details: 'Fresh vegetables, fruits, adequate hydration, and reduced processed foods.',
  }

  const bpReading: BPReading = {
    id: makeId('bp'),
    patientId: patientId,
    date: new Date().toISOString().slice(0, 10),
    time: 'Morning',
    value: '120/80',
    note: 'Stable',
  }

  const sugarReading: SugarReading = {
    id: makeId('sugar'),
    patientId: patientId,
    date: new Date().toISOString().slice(0, 10),
    time: 'Fasting',
    value: '96 mg/dL',
    context: 'Normal',
  }

  return {
    patients: [patient],
    prescriptions: [prescription],
    medicines,
    payments: [],
    dietCharts: [dietChart],
    bpReadings: [bpReading],
    sugarReadings: [sugarReading],
    followUps: [followUp],
    notes: [note],
    appointments: [appointment],
  }
}

function App() {
  const [clinic, setClinic] = useState<ClinicData>(() => readClinicData())
  const [activeTab, setActiveTab] = useState<'dashboard' | 'patients' | 'visits' | 'prescriptions' | 'medicines' | 'billing' | 'diet' | 'bp' | 'sugar'>('dashboard')
  const [selectedPatientId, setSelectedPatientId] = useState<string | null>(null)
  const [selectedPrescriptionId, setSelectedPrescriptionId] = useState<string | null>(null)
  const [selectedDate, setSelectedDate] = useState(new Date().toISOString().slice(0, 10))
  const [searchTerm, setSearchTerm] = useState('')
  const [followUpForm, setFollowUpForm] = useState({
    patientId: '',
    date: new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10),
    note: '',
  })
  const [appointmentForm, setAppointmentForm] = useState({
    patientId: '',
    date: new Date(Date.now() + 3 * 86400000).toISOString().slice(0, 10),
    time: '10:30 AM',
    reason: '',
  })
  const [patientForm, setPatientForm] = useState({
    name: '',
    age: '',
    gender: 'Male',
    contact: '',
    address: '',
    lastComplaint: '',
    history: '',
    followup: '7 days',
  })
  const [draft, setDraft] = useState<DraftPrescription>(() => emptyDraft())
  const [selectedMedicineId, setSelectedMedicineId] = useState('')
  const [medicineDraft, setMedicineDraft] = useState({
    name: '',
    form: 'Drops',
    price: '0',
  })
  const [paymentForm, setPaymentForm] = useState({
    patientId: '',
    amount: '0',
    note: 'Consultation payment',
  })
  const [dietForm, setDietForm] = useState({
    patientId: '',
    title: '',
    details: '',
  })
  const [bpForm, setBpForm] = useState({
    patientId: '',
    date: new Date().toISOString().slice(0, 10),
    time: 'Morning',
    value: '',
    note: '',
  })
  const [sugarForm, setSugarForm] = useState({
    patientId: '',
    date: new Date().toISOString().slice(0, 10),
    time: 'Fasting',
    value: '',
    context: '',
  })
  const [noteForm, setNoteForm] = useState({
    patientId: '',
    date: new Date().toISOString().slice(0, 10),
    title: '',
    body: '',
  })
  const [toast, setToast] = useState('')
  const [submitLockId, setSubmitLockId] = useState<string | null>(null)
  const lockRef = useRef<string | null>(null)

  useEffect(() => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(clinic))
  }, [clinic])

  useEffect(() => {
    if (!toast) return
    const timer = window.setTimeout(() => setToast(''), 2000)
    return () => window.clearTimeout(timer)
  }, [toast])

  const patientMap = useMemo(
    () => new Map(clinic.patients.map((patient) => [patient.id, patient])),
    [clinic.patients],
  )

  const patientFilter = useMemo(() => {
    const q = searchTerm.trim().toLowerCase()
    if (!q) return clinic.patients
    return clinic.patients.filter((patient) => {
      const haystack = `${patient.name} ${patient.contact} ${patient.address} ${patient.id}`.toLowerCase()
      return haystack.includes(q)
    })
  }, [clinic.patients, searchTerm])

  const selectedPatient = selectedPatientId ? patientMap.get(selectedPatientId) ?? null : null
  const selectedPrescription = selectedPrescriptionId
    ? clinic.prescriptions.find((prescription) => prescription.id === selectedPrescriptionId) ?? null
    : clinic.prescriptions[0] ?? null
  const medicineReferenceRows = [...clinic.medicines].sort((a, b) => a.name.localeCompare(b.name))
  const totalBilled = clinic.prescriptions.reduce(
    (sum, prescription) => sum + prescription.medicines.reduce((medSum, med) => medSum + med.price, 0) + prescription.consultFee,
    0,
  )

  const totalPaid = clinic.payments.reduce((sum, payment) => sum + payment.amount, 0) + clinic.prescriptions.reduce((sum, prescription) => sum + prescription.consultFee, 0)

  const visitEntries = useMemo(
    () =>
      [...clinic.prescriptions]
        .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime())
        .map((prescription) => ({
          ...prescription,
          patient: patientMap.get(prescription.patientId),
        })),
    [clinic.prescriptions, patientMap],
  )

  const filteredVisits = useMemo(() => {
    const q = searchTerm.trim().toLowerCase()
    return visitEntries.filter((entry) => {
      if (!q) return true
      return `${entry.patient?.name ?? ''} ${entry.patient?.contact ?? ''} ${entry.patientId}`.toLowerCase().includes(q)
    })
  }, [searchTerm, visitEntries])

  const stats = {
    patients: clinic.patients.length,
    prescriptions: clinic.prescriptions.length,
    revenue: totalPaid,
    outstanding: Math.max(totalBilled - totalPaid, 0),
  }

  const upcomingFollowUps = useMemo(
    () =>
      [...clinic.followUps]
        .filter((item) => item.status === 'pending')
        .sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime())
        .map((item) => ({ ...item, patient: patientMap.get(item.patientId) })),
    [clinic.followUps, patientMap],
  )

  const patientNotes = useMemo(
    () => [...clinic.notes].sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime()),
    [clinic.notes],
  )

  const upcomingAppointments = useMemo(
    () =>
      [...clinic.appointments]
        .filter((item) => item.status === 'scheduled')
        .sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime()),
    [clinic.appointments],
  )

  function updateDraftField<K extends keyof DraftPrescription>(key: K, value: DraftPrescription[K]) {
    setDraft((current) => ({ ...current, [key]: value }))
  }

  function handleCreatePatient() {
    if (!patientForm.name.trim()) {
      setToast('Patient name is required.')
      return
    }

    const newPatient: Patient = {
      id: makeId('pat'),
      name: patientForm.name.trim(),
      age: patientForm.age,
      gender: patientForm.gender,
      contact: patientForm.contact,
      address: patientForm.address,
      date: new Date().toISOString().slice(0, 10),
      followup: patientForm.followup || '7 days',
      lastComplaint: patientForm.lastComplaint,
      history: patientForm.history,
    }

    setClinic((current) => ({
      ...current,
      patients: [newPatient, ...current.patients],
    }))
    setPatientForm({
      name: '',
      age: '',
      gender: 'Male',
      contact: '',
      address: '',
      lastComplaint: '',
      history: '',
      followup: '7 days',
    })
    setSelectedPatientId(newPatient.id)
    setDraft((current) => ({ ...current, patientId: newPatient.id }))
    setToast('Patient registered successfully.')
  }

  function handleDeletePatient(id: string) {
    if (!window.confirm('Delete patient and all linked records?')) return
    setClinic((current) => ({
      ...current,
      medicines: current.medicines,
      patients: current.patients.filter((patient) => patient.id !== id),
      prescriptions: current.prescriptions.filter((prescription) => prescription.patientId !== id),
      payments: current.payments.filter((payment) => payment.patientId !== id),
      dietCharts: current.dietCharts.filter((chart) => chart.patientId !== id),
      bpReadings: current.bpReadings.filter((reading) => reading.patientId !== id),
      sugarReadings: current.sugarReadings.filter((reading) => reading.patientId !== id),
      followUps: current.followUps.filter((item) => item.patientId !== id),
    }))
    setSelectedPatientId((current) => (current === id ? null : current))
    setToast('Patient deleted.')
  }

  function addMedicineToDraft() {
    const chosenMedicine = clinic.medicines.find((medicine) => medicine.id === selectedMedicineId)
    if (!chosenMedicine) {
      setToast('Select a medicine first.')
      return
    }

    const nextEntry: PrescriptionMedicine = {
      id: makeId('rxmed'),
      medicineId: chosenMedicine.id,
      medicineName: chosenMedicine.name,
      potency: '30C',
      dose: '5 drops',
      frequency: 'BD',
      timing: 'After meals',
      price: chosenMedicine.price || 90,
      medForm: chosenMedicine.form,
    }

    setDraft((current) => ({
      ...current,
      medicines: [...current.medicines, nextEntry],
    }))
    setSelectedMedicineId('')
    setToast(`${chosenMedicine.name} added to prescription.`)
  }

  function removeDraftMedicine(id: string) {
    setDraft((current) => ({
      ...current,
      medicines: current.medicines.filter((item) => item.id !== id),
    }))
  }

  function handleGeneratePrescription() {
    if (submitLockId || lockRef.current) return
    if (!draft.patientId) {
      setToast('Choose a patient before generating a prescription.')
      return
    }
    if (!draft.medicines.length) {
      setToast('Add at least one medicine to the prescription.')
      return
    }

    const lock = makeId('submit')
    lockRef.current = lock
    setSubmitLockId(lock)

    const newPrescription: Prescription = {
      id: makeId('rx'),
      patientId: draft.patientId,
      createdAt: new Date().toISOString(),
      date: draft.date,
      complaint: draft.complaint,
      symptoms: draft.symptoms,
      history: draft.history,
      diagnosis: draft.diagnosis,
      medicines: draft.medicines,
      instructions: draft.instructions,
      followup: draft.followup,
      consultFee: draft.consultFee,
      showPrice: draft.showPrice,
      hideNames: draft.hideNames,
      vitals: draft.vitals,
    }

    setClinic((current) => ({
      ...current,
      prescriptions: [newPrescription, ...current.prescriptions],
      patients: current.patients.map((patient) =>
        patient.id === draft.patientId
          ? {
              ...patient,
              followup: draft.followup,
              lastComplaint: draft.complaint,
              history: draft.history || patient.history,
              date: draft.date,
            }
          : patient,
      ),
    }))

    setSelectedPrescriptionId(newPrescription.id)
    setDraft(emptyDraft())
    setSelectedMedicineId('')
    setSubmitLockId(null)
    lockRef.current = null
    setToast('Prescription generated successfully.')
  }

  function handleDuplicatePrescription(prescription: Prescription) {
    const duplicated: Prescription = {
      ...prescription,
      id: makeId('rx'),
      createdAt: new Date().toISOString(),
      date: new Date().toISOString().slice(0, 10),
      medicines: prescription.medicines.map((med) => ({ ...med, id: makeId('rxmed') })),
    }

    setClinic((current) => ({
      ...current,
      prescriptions: [duplicated, ...current.prescriptions],
    }))
    setSelectedPrescriptionId(duplicated.id)
    setToast('Prescription duplicated.')
  }

  function handleAddMedicine() {
    if (!medicineDraft.name.trim()) {
      setToast('Medicine name is required.')
      return
    }

    const nextCodeIndex = clinic.medicines.length + 1
    const newMedicine: Medicine = {
      id: makeId('med'),
      code: `NAH/${String(nextCodeIndex + 100)}`,
      name: medicineDraft.name.trim(),
      form: medicineDraft.form,
      price: Number(medicineDraft.price) || 0,
    }

    setClinic((current) => ({
      ...current,
      medicines: [newMedicine, ...current.medicines],
    }))
    setMedicineDraft({ name: '', form: 'Drops', price: '0' })
    setToast('Medicine saved to inventory.')
  }

  function handleCreatePayment() {
    if (!paymentForm.patientId) {
      setToast('Select a patient before recording a payment.')
      return
    }

    const amount = Number(paymentForm.amount) || 0
    if (amount <= 0) {
      setToast('Payment must be greater than zero.')
      return
    }

    const payment: Payment = {
      id: makeId('pay'),
      patientId: paymentForm.patientId,
      date: new Date().toISOString().slice(0, 10),
      amount,
      note: paymentForm.note.trim() || 'Cash payment',
    }

    setClinic((current) => ({
      ...current,
      payments: [payment, ...current.payments],
    }))
    setPaymentForm({ patientId: paymentForm.patientId, amount: '0', note: 'Consultation payment' })
    setToast('Payment recorded successfully.')
  }

  function handleAddDietChart() {
    if (!dietForm.patientId || !dietForm.title.trim()) {
      setToast('Select a patient and give the diet chart a title.')
      return
    }

    const newChart: DietChart = {
      id: makeId('diet'),
      patientId: dietForm.patientId,
      date: new Date().toISOString().slice(0, 10),
      title: dietForm.title.trim(),
      details: dietForm.details.trim() || 'Follow as advised.',
    }

    setClinic((current) => ({
      ...current,
      dietCharts: [newChart, ...current.dietCharts],
    }))
    setDietForm({ patientId: dietForm.patientId, title: '', details: '' })
    setToast('Diet chart assigned.')
  }

  function handleAddBPReading() {
    if (!bpForm.patientId || !bpForm.value.trim()) {
      setToast('Select a patient and enter a blood pressure reading.')
      return
    }

    const newReading: BPReading = {
      id: makeId('bp'),
      patientId: bpForm.patientId,
      date: bpForm.date,
      time: bpForm.time,
      value: bpForm.value.trim(),
      note: bpForm.note.trim() || 'Recorded',
    }

    setClinic((current) => ({
      ...current,
      bpReadings: [newReading, ...current.bpReadings],
    }))
    setBpForm({ patientId: bpForm.patientId, date: new Date().toISOString().slice(0, 10), time: 'Morning', value: '', note: '' })
    setToast('Blood pressure reading recorded.')
  }

  function handleAddSugarReading() {
    if (!sugarForm.patientId || !sugarForm.value.trim()) {
      setToast('Select a patient and enter a blood sugar reading.')
      return
    }

    const newReading: SugarReading = {
      id: makeId('sugar'),
      patientId: sugarForm.patientId,
      date: sugarForm.date,
      time: sugarForm.time,
      value: sugarForm.value.trim(),
      context: sugarForm.context.trim() || 'Recorded',
    }

    setClinic((current) => ({
      ...current,
      sugarReadings: [newReading, ...current.sugarReadings],
    }))
    setSugarForm({ patientId: sugarForm.patientId, date: new Date().toISOString().slice(0, 10), time: 'Fasting', value: '', context: '' })
    setToast('Blood sugar reading recorded.')
  }

  function handleAddFollowUp() {
    if (!followUpForm.patientId) {
      setToast('Select a patient for the follow-up.')
      return
    }

    const newFollowUp: FollowUpItem = {
      id: makeId('fup'),
      patientId: followUpForm.patientId,
      date: followUpForm.date,
      note: followUpForm.note.trim() || 'Follow up review',
      status: 'pending',
    }

    setClinic((current) => ({
      ...current,
      followUps: [newFollowUp, ...current.followUps],
    }))
    setFollowUpForm({ patientId: followUpForm.patientId, date: new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10), note: '' })
    setToast('Follow-up scheduled.')
  }

  function handleToggleFollowUp(id: string) {
    setClinic((current) => ({
      ...current,
      followUps: current.followUps.map((item) =>
        item.id === id
          ? { ...item, status: item.status === 'pending' ? 'done' : 'pending' }
          : item,
      ),
    }))
  }

  function handleAddNote() {
    if (!noteForm.patientId || !noteForm.title.trim()) {
      setToast('Select a patient and give the note a title.')
      return
    }

    const newNote: ClinicalNote = {
      id: makeId('note'),
      patientId: noteForm.patientId,
      date: noteForm.date,
      title: noteForm.title.trim(),
      body: noteForm.body.trim() || 'No additional notes.',
    }

    setClinic((current) => ({
      ...current,
      notes: [newNote, ...current.notes],
    }))
    setNoteForm({ patientId: noteForm.patientId, date: new Date().toISOString().slice(0, 10), title: '', body: '' })
    setToast('Clinical note saved.')
  }

  function handleAddAppointment() {
    if (!appointmentForm.patientId) {
      setToast('Select a patient before scheduling the appointment.')
      return
    }

    const newAppointment: Appointment = {
      id: makeId('apt'),
      patientId: appointmentForm.patientId,
      date: appointmentForm.date,
      time: appointmentForm.time,
      reason: appointmentForm.reason.trim() || 'Consultation',
      status: 'scheduled',
    }

    setClinic((current) => ({
      ...current,
      appointments: [newAppointment, ...current.appointments],
    }))
    setAppointmentForm({ patientId: appointmentForm.patientId, date: new Date(Date.now() + 3 * 86400000).toISOString().slice(0, 10), time: '10:30 AM', reason: '' })
    setToast('Appointment scheduled.')
  }

  function handleImportBackup(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    if (!file) return

    const reader = new FileReader()
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result)) as Partial<ClinicData>
        if (!parsed || typeof parsed !== 'object') {
          throw new Error('invalid backup file')
        }
        if (!Array.isArray(parsed.patients) || !Array.isArray(parsed.prescriptions) || !Array.isArray(parsed.medicines)) {
          throw new Error('invalid backup file')
        }
        const fallbackPatientId = parsed.patients[0]?.id ?? ''
        const normalizedMedicines = parsed.medicines.map(normalizeMedicine)
        const nextClinic: ClinicData = {
          patients: parsed.patients.map((patient) => ({
            ...patient,
            id: patient.id || makeId('pat'),
            name: patient.name || 'Unknown patient',
            age: patient.age ?? '',
            gender: patient.gender ?? 'Male',
            contact: patient.contact ?? '',
            address: patient.address ?? '',
            date: patient.date ?? new Date().toISOString().slice(0, 10),
            followup: patient.followup ?? '7 days',
            lastComplaint: patient.lastComplaint ?? '',
            history: patient.history ?? '',
          })),
          prescriptions: parsed.prescriptions.map((prescription) => ({
            ...prescription,
            id: prescription.id || makeId('rx'),
            patientId: prescription.patientId || fallbackPatientId,
            createdAt: prescription.createdAt || new Date().toISOString(),
            date: prescription.date || new Date().toISOString().slice(0, 10),
            complaint: prescription.complaint || '',
            symptoms: prescription.symptoms || '',
            history: prescription.history || '',
            diagnosis: prescription.diagnosis || '',
            medicines: Array.isArray(prescription.medicines) ? prescription.medicines.map((item) => ({
              ...item,
              id: item.id || makeId('rxmed'),
              medicineId: item.medicineId || normalizedMedicines[0]?.id || '',
              medicineName: item.medicineName || normalizedMedicines[0]?.name || 'Medicine',
              potency: item.potency ?? '',
              dose: item.dose ?? '',
              frequency: item.frequency ?? '',
              timing: item.timing ?? '',
              price: Number(item.price) || 0,
              medForm: item.medForm || 'Drops',
            })) : [],
            instructions: prescription.instructions || 'Take as directed.',
            followup: prescription.followup || '7 days',
            consultFee: Number(prescription.consultFee) || 0,
            showPrice: Boolean(prescription.showPrice),
            hideNames: Boolean(prescription.hideNames),
            vitals: {
              bp: prescription.vitals?.bp ?? '',
              pulse: prescription.vitals?.pulse ?? '',
              temp: prescription.vitals?.temp ?? '',
              weight: prescription.vitals?.weight ?? '',
              spo2: prescription.vitals?.spo2 ?? '',
            },
          })),
          medicines: normalizedMedicines,
          payments: Array.isArray(parsed.payments) ? parsed.payments.map((payment) => ({
            ...payment,
            id: payment.id || makeId('pay'),
            patientId: payment.patientId || fallbackPatientId,
            date: payment.date || new Date().toISOString().slice(0, 10),
            amount: Number(payment.amount) || 0,
            note: payment.note || 'Payment',
          })) : [],
          dietCharts: Array.isArray(parsed.dietCharts) ? parsed.dietCharts.map((chart) => ({
            ...chart,
            id: chart.id || makeId('diet'),
            patientId: chart.patientId || fallbackPatientId,
            date: chart.date || new Date().toISOString().slice(0, 10),
            title: chart.title || 'Diet chart',
            details: chart.details || 'Follow as advised.',
          })) : [],
          bpReadings: Array.isArray(parsed.bpReadings) ? parsed.bpReadings.map((reading) => ({
            ...reading,
            id: reading.id || makeId('bp'),
            patientId: reading.patientId || fallbackPatientId,
            date: reading.date || new Date().toISOString().slice(0, 10),
            time: reading.time || 'Morning',
            value: reading.value || '',
            note: reading.note || 'Recorded',
          })) : [],
          sugarReadings: Array.isArray(parsed.sugarReadings) ? parsed.sugarReadings.map((reading) => ({
            ...reading,
            id: reading.id || makeId('sugar'),
            patientId: reading.patientId || fallbackPatientId,
            date: reading.date || new Date().toISOString().slice(0, 10),
            time: reading.time || 'Fasting',
            value: reading.value || '',
            context: reading.context || 'Recorded',
          })) : [],
          followUps: Array.isArray(parsed.followUps) ? parsed.followUps.map((item) => ({
            ...item,
            id: item.id || makeId('fup'),
            patientId: item.patientId || fallbackPatientId,
            date: item.date || new Date().toISOString().slice(0, 10),
            note: item.note || 'Follow-up review',
            status: item.status === 'done' ? 'done' : 'pending',
          })) : [],
          notes: Array.isArray(parsed.notes) ? parsed.notes.map((item) => ({
            ...item,
            id: item.id || makeId('note'),
            patientId: item.patientId || fallbackPatientId,
            date: item.date || new Date().toISOString().slice(0, 10),
            title: item.title || 'Clinical note',
            body: item.body || 'No additional notes.',
          })) : [],
          appointments: Array.isArray(parsed.appointments) ? parsed.appointments.map((item) => ({
            ...item,
            id: item.id || makeId('apt'),
            patientId: item.patientId || fallbackPatientId,
            date: item.date || new Date().toISOString().slice(0, 10),
            time: item.time || '10:30 AM',
            reason: item.reason || 'Consultation',
            status: item.status === 'done' ? 'done' : item.status === 'cancelled' ? 'cancelled' : 'scheduled',
          })) : [],
        }
        setClinic(nextClinic)
        setToast('Backup imported successfully.')
      } catch {
        setToast('Import failed. Please use a valid clinic backup file.')
      }
    }
    reader.readAsText(file)
    event.target.value = ''
  }

  function handleExportBackup() {
    const blob = new Blob([JSON.stringify(clinic, null, 2)], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = `naseem-clinic-backup-${new Date().toISOString().slice(0, 10)}.json`
    anchor.click()
    URL.revokeObjectURL(url)
    setToast('Clinic backup downloaded.')
  }

  function handleResetClinic() {
    if (!window.confirm('Reset all clinic data? This cannot be undone.')) return
    const next = seedClinicData()
    setClinic(next)
    setDraft(emptyDraft())
    setSelectedPatientId(next.patients[0]?.id ?? null)
    setPaymentForm({ patientId: next.patients[0]?.id ?? '', amount: '0', note: 'Consultation payment' })
    setDietForm({ patientId: next.patients[0]?.id ?? '', title: '', details: '' })
    setBpForm({ patientId: next.patients[0]?.id ?? '', date: new Date().toISOString().slice(0, 10), time: 'Morning', value: '', note: '' })
    setSugarForm({ patientId: next.patients[0]?.id ?? '', date: new Date().toISOString().slice(0, 10), time: 'Fasting', value: '', context: '' })
    setFollowUpForm({ patientId: next.patients[0]?.id ?? '', date: new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10), note: '' })
    setNoteForm({ patientId: next.patients[0]?.id ?? '', date: new Date().toISOString().slice(0, 10), title: '', body: '' })
    setAppointmentForm({ patientId: next.patients[0]?.id ?? '', date: new Date(Date.now() + 3 * 86400000).toISOString().slice(0, 10), time: '10:30 AM', reason: '' })
    setToast('Clinic data reset.')
  }

  const selectedDateVisits = clinic.prescriptions.filter((prescription) => prescription.date === selectedDate)

  const patientLedger = (patientId: string) => {
    const prescriptions = clinic.prescriptions.filter((prescription) => prescription.patientId === patientId)
    const payments = clinic.payments.filter((payment) => payment.patientId === patientId)
    const totalBilled = prescriptions.reduce(
      (sum, prescription) => sum + prescription.medicines.reduce((medSum, med) => medSum + med.price, 0) + prescription.consultFee,
      0,
    )
    const totalPaid = payments.reduce((sum, payment) => sum + payment.amount, 0)

    return {
      totalBilled,
      totalPaid,
      balance: Math.max(totalBilled - totalPaid, 0),
      prescriptions,
      payments,
    }
  }

  function buildPrescriptionDocument(prescription: Prescription) {
    const patient = patientMap.get(prescription.patientId)
    const medicineRows = prescription.medicines
      .map((item, index) => {
        const visibleName = prescription.hideNames ? `Form #${index + 1}` : item.medicineName
        const code = clinic.medicines.find((medicine) => medicine.id === item.medicineId)?.code ?? `NAH/${index + 101}`
        const displayName = `${visibleName} (${code})`
        const priceMarkup = prescription.showPrice ? `<td>${currency.format(item.price || 0)}</td>` : ''
        return `
          <tr>
            <td>${index + 1}</td>
            <td>${displayName}</td>
            <td>${item.potency || '—'}</td>
            <td>${item.dose || '—'}</td>
            <td>${item.frequency || '—'}</td>
            ${priceMarkup}
          </tr>
        `
      })
      .join('')

    const priceHeader = prescription.showPrice ? '<th>Price</th>' : ''
    const printable = `
      <html>
        <head>
          <meta charset="UTF-8" />
          <title>Prescription</title>
          <style>
            * { box-sizing: border-box; }
            body {
              margin: 0;
              font-family: Arial, Helvetica, sans-serif;
              background: #eef2fb;
              color: #1f2433;
            }
            .page {
              width: 820px;
              margin: 28px auto;
              background: #f8f9fd;
              border: 1px solid #dfe5f7;
              border-radius: 18px;
              box-shadow: 0 10px 28px rgba(32, 46, 88, 0.12);
              overflow: hidden;
            }
            .header-bar {
              height: 6px;
              background: linear-gradient(90deg, #1f2c5d 0%, #5b78ff 42%, #7ed6ff 100%);
            }
            .content {
              padding: 20px 22px 12px;
            }
            .brand-row {
              display: flex;
              align-items: center;
              justify-content: space-between;
              padding: 4px 0 12px;
              border-bottom: 1px solid #d6def6;
            }
            .brand-wrap {
              display: flex;
              align-items: center;
              gap: 14px;
            }
            .logo {
              width: 52px;
              height: 52px;
              border-radius: 50%;
              background: linear-gradient(135deg, #1d54c9, #4fa4ff);
              color: #fff;
              display: flex;
              align-items: center;
              justify-content: center;
              font-weight: 700;
              font-size: 26px;
              box-shadow: inset 0 0 0 3px rgba(255,255,255,0.4);
            }
            .clinic-name {
              font-size: 24px;
              font-weight: 700;
              letter-spacing: -0.5px;
              color: #202b45;
            }
            .clinic-sub {
              font-size: 13px;
              color: #4e5a7b;
              margin-top: 2px;
            }
            .meta {
              display: grid;
              grid-template-columns: 1.1fr 1fr 1fr;
              gap: 8px 18px;
              font-size: 12px;
              color: #3e495f;
              background: #eef3ff;
              border-radius: 10px;
              padding: 12px 14px;
              margin: 18px 0 10px;
            }
            .meta strong { color: #1d2436; }
            .section-label {
              display: flex;
              align-items: center;
              gap: 8px;
              font-size: 14px;
              font-weight: 700;
              color: #3d4d74;
              margin: 18px 0 8px;
            }
            .section-label::before {
              content: "";
              width: 4px;
              height: 18px;
              background: #3d6ef7;
              border-radius: 3px;
              display: inline-block;
            }
            .prescription-box {
              border: 1px solid #dfe7ff;
              border-radius: 12px;
              background: #fff;
              padding: 4px 0 0;
              overflow: hidden;
            }
            .pill-row {
              display: flex;
              justify-content: space-between;
              align-items: center;
              padding: 10px 14px 8px;
              font-size: 12px;
              color: #3f4d71;
            }
            .badge {
              display: inline-flex;
              align-items: center;
              background: #e9efff;
              color: #2447b8;
              font-weight: 700;
              border-radius: 999px;
              padding: 4px 10px;
            }
            table {
              width: 100%;
              border-collapse: collapse;
              font-size: 12px;
            }
            th, td {
              text-align: left;
              border-top: 1px solid #e5ebff;
              padding: 8px 10px;
            }
            th {
              color: #2d3d68;
              font-size: 11px;
              letter-spacing: 0.08em;
              text-transform: uppercase;
              background: #f7f9ff;
            }
            .notes {
              margin-top: 12px;
              font-size: 12px;
              color: #2d3a52;
              line-height: 1.7;
              background: #f9fbff;
              border-top: 1px solid #e3ebff;
              padding: 12px 14px 10px;
            }
            .footer-row {
              display: flex;
              justify-content: space-between;
              align-items: flex-end;
              padding: 12px 14px 18px;
              font-size: 12px;
              color: #384866;
            }
            .signature {
              text-align: center;
              min-width: 180px;
              border-top: 1px solid #2d415c;
              padding-top: 6px;
            }
            .muted-copy {
              font-size: 11px;
              color: #687795;
              font-style: italic;
            }
            @media print {
              body { background: white; }
              .page { width: 100%; margin: 0; box-shadow: none; border: none; border-radius: 0; }
            }
          </style>
        </head>
        <body>
          <div class="page">
            <div class="header-bar"></div>
            <div class="content">
              <div class="brand-row">
                <div class="brand-wrap">
                  <div class="logo">R</div>
                  <div>
                    <div class="clinic-name">Naseem Ashraf Homeo Clinic</div>
                    <div class="clinic-sub">Dr. Muhammad Nabeel Ashraf • Homoeopathic Practitioner</div>
                  </div>
                </div>
              </div>

              <div class="meta">
                <div><strong>Patient:</strong> ${patient?.name ?? 'Unknown'}</div>
                <div><strong>Age / Gender:</strong> ${patient?.age ?? '—'} / ${patient?.gender ?? '—'}</div>
                <div><strong>Date:</strong> ${prescription.date}</div>
                <div><strong>Contact:</strong> ${patient?.contact ?? '—'}</div>
                <div><strong>Address:</strong> ${patient?.address ?? '—'}</div>
                <div><strong>Follow-up:</strong> ${prescription.followup || '—'}</div>
              </div>

              <div class="section-label">Billing</div>
              <div class="prescription-box">
                <div class="pill-row">
                  <span class="badge">Consultation</span>
                  <span>${currency.format(prescription.consultFee || 0)}</span>
                </div>
                <table>
                  <thead>
                    <tr>
                      <th>#</th>
                      <th>Medicine</th>
                      <th>Potency</th>
                      <th>Dose</th>
                      <th>Frequency</th>
                      ${priceHeader}
                    </tr>
                  </thead>
                  <tbody>${medicineRows}</tbody>
                </table>
                <div class="muted-copy" style="padding: 10px 12px 12px;">
                  Medicines are listed by dispending reference number. Match against the clinic's Medicine Reference Sheet.
                </div>
              </div>

              <div class="section-label">Instructions</div>
              <div class="notes">
                <div><strong>Advice:</strong> ${prescription.instructions || 'Take as directed.'}</div>
                <div style="margin-top: 8px;"><strong>Diagnosis:</strong> ${prescription.diagnosis || '—'}</div>
              </div>

              <div class="footer-row">
                <div style="display:flex;flex-direction:column;gap:6px;">
                  <span>Follow-up: ${prescription.followup || '—'}</span>
                  <span class="muted-copy">This is a computer-generated prescription.</span>
                </div>
                <div class="signature">No signature required.</div>
              </div>
            </div>
          </div>
        </body>
      </html>
    `

    return printable
  }

  function handleDownloadPrescription(prescription: Prescription) {
    const printable = buildPrescriptionDocument(prescription)
    const blob = new Blob([printable], { type: 'text/html' })
    const url = URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = `prescription-${prescription.id}.html`
    anchor.click()
    URL.revokeObjectURL(url)
  }

  function handlePrintPrescription(prescription: Prescription) {
    const printable = buildPrescriptionDocument(prescription)
    const newWindow = window.open('', '_blank', 'width=900,height=1200')
    if (!newWindow) {
      setToast('Print popup blocked. Please allow popups and retry.')
      return
    }
    newWindow.document.write(printable)
    newWindow.document.close()
    newWindow.focus()
    newWindow.print()
  }

  function buildMedicineReferenceDocument() {
    const rows = medicineReferenceRows
      .map((medicine, index) => `<tr><td>${index + 1}</td><td>${medicine.code}</td><td>${medicine.name}</td><td>${medicine.form}</td><td>${currency.format(medicine.price || 0)}</td></tr>`)
      .join('')

    return `
      <html>
        <head>
          <meta charset="UTF-8" />
          <title>Medicine Reference Sheet</title>
          <style>
            body { font-family: Arial, sans-serif; margin: 24px; color: #1f2433; }
            table { width: 100%; border-collapse: collapse; }
            th, td { border: 1px solid #dde7ff; padding: 8px; text-align: left; font-size: 12px; }
            h1 { font-size: 22px; margin-bottom: 12px; }
          </style>
        </head>
        <body>
          <h1>Naseem Ashraf Homeo Clinic — Medicine Reference Chart</h1>
          <table>
            <thead><tr><th>#</th><th>Code</th><th>Name</th><th>Form</th><th>Price</th></tr></thead>
            <tbody>${rows}</tbody>
          </table>
        </body>
      </html>
    `
  }

  function handleDownloadMedicineReference() {
    const printable = buildMedicineReferenceDocument()
    const blob = new Blob([printable], { type: 'text/html' })
    const url = URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = 'medicine-reference-chart.html'
    anchor.click()
    URL.revokeObjectURL(url)
    setToast('Medicine reference chart downloaded.')
  }

  function handlePrintMedicineReference() {
    const printable = buildMedicineReferenceDocument()
    const newWindow = window.open('', '_blank', 'width=900,height=1200')
    if (!newWindow) {
      setToast('Print popup blocked. Please allow popups and retry.')
      return
    }
    newWindow.document.write(printable)
    newWindow.document.close()
    newWindow.focus()
    newWindow.print()
  }

  return (
    <div className="clinic-app-shell">
      <aside className="sidebar">
        <div className="brand-box">
          <div className="brand-mark">N</div>
          <div>
            <div className="brand-name">Naseem Ashraf</div>
            <div className="brand-tag">Homeo Clinic</div>
          </div>
        </div>

        <nav className="sidebar-nav">
          {[
            ['dashboard', 'Dashboard'],
            ['patients', 'Patients'],
            ['visits', 'Visit Register'],
            ['prescriptions', 'Prescriptions'],
            ['billing', 'Billing'],
            ['diet', 'Diet Charts'],
            ['bp', 'BP Monitoring'],
            ['sugar', 'Sugar Monitoring'],
            ['medicines', 'Medicines'],
          ].map(([key, label]) => (
            <button
              key={key}
              type="button"
              className={activeTab === key ? 'nav-item active' : 'nav-item'}
              onClick={() => setActiveTab(key as typeof activeTab)}
            >
              {label}
            </button>
          ))}
        </nav>

        <div className="sidebar-foot">
          <div className="info-pill">Local backup ready</div>
        </div>
      </aside>

      <main className="main-content">
        <header className="topbar">
          <div>
            <p className="eyebrow">Clinic management</p>
            <h1>Dr. Muhammad Nabeel Ashraf</h1>
          </div>
          <div className="topbar-actions">
            <button type="button" className="secondary-btn" onClick={handleExportBackup}>Export backup</button>
            <label className="secondary-btn file-label">
              Import backup
              <input type="file" accept="application/json" onChange={handleImportBackup} />
            </label>
            <button type="button" className="danger-btn" onClick={handleResetClinic}>Reset</button>
          </div>
        </header>

        {toast && <div className="toast">{toast}</div>}

        {activeTab === 'dashboard' && (
          <section className="content-panel">
            <div className="stats-grid">
              <article className="stat-card purple">
                <span>Total Patients</span>
                <strong>{stats.patients}</strong>
                <small>Across complete profile history</small>
              </article>
              <article className="stat-card blue">
                <span>Prescriptions</span>
                <strong>{stats.prescriptions}</strong>
                <small>This practice record</small>
              </article>
              <article className="stat-card green">
                <span>Revenue</span>
                <strong>{currency.format(stats.revenue)}</strong>
                <small>Consultation and medicine billing</small>
              </article>
              <article className="stat-card amber">
                <span>Outstanding</span>
                <strong>{currency.format(stats.outstanding)}</strong>
                <small>Open balance</small>
              </article>
            </div>

            <div className="dashboard-grid">
              <div className="panel-card">
                <div className="panel-header">
                  <h3>Recent visits</h3>
                </div>
                <ul className="list-stack">
                  {visitEntries.slice(0, 5).map((entry) => (
                    <li key={entry.id}>
                      <div>
                        <strong>{entry.patient?.name ?? 'Unknown patient'}</strong>
                        <small>{entry.date}</small>
                      </div>
                      <span>{entry.complaint}</span>
                    </li>
                  ))}
                </ul>
              </div>

              <div className="panel-card">
                <div className="panel-header">
                  <h3>Upcoming follow-ups</h3>
                </div>
                <ul className="list-stack">
                  {upcomingFollowUps.slice(0, 5).map((item) => (
                    <li key={item.id}>
                      <div>
                        <strong>{item.patient?.name ?? 'Unknown patient'}</strong>
                        <small>{item.date}</small>
                      </div>
                      <span>{item.note}</span>
                    </li>
                  ))}
                  {!upcomingFollowUps.length && <li><span>No pending follow-ups.</span></li>}
                </ul>
              </div>

              <div className="panel-card full-span">
                <div className="panel-header">
                  <h3>Upcoming appointments</h3>
                </div>
                <ul className="list-stack">
                  {upcomingAppointments.slice(0, 5).map((item) => (
                    <li key={item.id}>
                      <div>
                        <strong>{patientMap.get(item.patientId)?.name ?? 'Unknown patient'}</strong>
                        <small>{item.date} · {item.time}</small>
                      </div>
                      <span>{item.reason}</span>
                    </li>
                  ))}
                  {!upcomingAppointments.length && <li><span>No scheduled appointments.</span></li>}
                </ul>
              </div>
            </div>
          </section>
        )}

        {activeTab === 'patients' && (
          <section className="content-panel">
            <div className="toolbar-box">
              <input
                type="search"
                value={searchTerm}
                onChange={(event) => setSearchTerm(event.target.value)}
                placeholder="Search by name, phone, or ID"
              />
              <button type="button" className="primary-btn" onClick={() => setActiveTab('prescriptions')}>New Prescription</button>
            </div>

            <div className="two-col-layout">
              <div className="panel-card">
                <div className="panel-header">
                  <h3>Patient registry</h3>
                </div>
                <table className="table-list">
                  <thead>
                    <tr>
                      <th>Name</th>
                      <th>Contact</th>
                      <th>Last Visit</th>
                      <th>Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {patientFilter.map((patient) => (
                      <tr key={patient.id}>
                        <td>{patient.name}</td>
                        <td>{patient.contact}</td>
                        <td>{patient.date}</td>
                        <td className="table-actions">
                          <button type="button" onClick={() => {
                            setSelectedPatientId(patient.id)
                            setPaymentForm((current) => ({ ...current, patientId: patient.id }))
                          }}>Profile</button>
                          <button type="button" className="danger-inline" onClick={() => handleDeletePatient(patient.id)}>Delete</button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="panel-card">
                <div className="panel-header">
                  <h3>Register patient</h3>
                </div>
                <div className="stack-form">
                  <input placeholder="Patient name" value={patientForm.name} onChange={(event) => setPatientForm((current) => ({ ...current, name: event.target.value }))} />
                  <div className="inline-fields">
                    <input placeholder="Age" value={patientForm.age} onChange={(event) => setPatientForm((current) => ({ ...current, age: event.target.value }))} />
                    <select value={patientForm.gender} onChange={(event) => setPatientForm((current) => ({ ...current, gender: event.target.value }))}>
                      <option>Male</option>
                      <option>Female</option>
                      <option>Other</option>
                    </select>
                  </div>
                  <input placeholder="Contact" value={patientForm.contact} onChange={(event) => setPatientForm((current) => ({ ...current, contact: event.target.value }))} />
                  <input placeholder="Address" value={patientForm.address} onChange={(event) => setPatientForm((current) => ({ ...current, address: event.target.value }))} />
                  <input placeholder="Last complaint" value={patientForm.lastComplaint} onChange={(event) => setPatientForm((current) => ({ ...current, lastComplaint: event.target.value }))} />
                  <input placeholder="Follow-up period" value={patientForm.followup} onChange={(event) => setPatientForm((current) => ({ ...current, followup: event.target.value }))} />
                  <textarea placeholder="History" value={patientForm.history} onChange={(event) => setPatientForm((current) => ({ ...current, history: event.target.value }))} />
                  <button type="button" className="primary-btn" onClick={handleCreatePatient}>Save patient</button>
                </div>
              </div>
            </div>

            {selectedPatient && (() => {
              const ledger = patientLedger(selectedPatient.id)
              return (
                <div className="panel-card profile-card">
                  <div className="panel-header">
                    <h3>{selectedPatient.name} profile</h3>
                  </div>
                  <div className="profile-meta">
                    <span>Age: {selectedPatient.age || '—'}</span>
                    <span>Gender: {selectedPatient.gender}</span>
                    <span>Phone: {selectedPatient.contact || '—'}</span>
                    <span>Address: {selectedPatient.address || '—'}</span>
                  </div>
                  <div className="ledger-grid">
                    <div className="ledger-box">
                      <span>Total billed</span>
                      <strong>{currency.format(ledger.totalBilled)}</strong>
                    </div>
                    <div className="ledger-box">
                      <span>Total paid</span>
                      <strong>{currency.format(ledger.totalPaid)}</strong>
                    </div>
                    <div className="ledger-box warning">
                      <span>Outstanding</span>
                      <strong>{currency.format(ledger.balance)}</strong>
                    </div>
                  </div>
                  <div className="payment-form-wrap">
                    <div className="stack-form compact-form">
                      <input type="number" min="1" value={paymentForm.amount} onChange={(event) => setPaymentForm((current) => ({ ...current, amount: event.target.value }))} placeholder="Amount" />
                      <input value={paymentForm.note} onChange={(event) => setPaymentForm((current) => ({ ...current, note: event.target.value }))} placeholder="Payment note" />
                      <button type="button" className="primary-btn" onClick={handleCreatePayment}>Record payment</button>
                    </div>
                  </div>

                  <div className="panel-card compact-inner">
                    <div className="panel-header">
                      <h3>Follow-up planner</h3>
                    </div>
                    <div className="stack-form compact-form">
                      <input type="date" value={followUpForm.date} onChange={(event) => setFollowUpForm((current) => ({ ...current, date: event.target.value }))} />
                      <input value={followUpForm.note} onChange={(event) => setFollowUpForm((current) => ({ ...current, note: event.target.value }))} placeholder="Follow-up note" />
                      <button type="button" className="secondary-btn" onClick={handleAddFollowUp}>Schedule follow-up</button>
                    </div>
                  </div>

                  <div className="panel-card compact-inner">
                    <div className="panel-header">
                      <h3>Clinical notes</h3>
                    </div>
                    <div className="stack-form compact-form">
                      <input type="date" value={noteForm.date} onChange={(event) => setNoteForm((current) => ({ ...current, date: event.target.value }))} />
                      <input value={noteForm.title} onChange={(event) => setNoteForm((current) => ({ ...current, title: event.target.value }))} placeholder="Note title" />
                      <textarea value={noteForm.body} onChange={(event) => setNoteForm((current) => ({ ...current, body: event.target.value }))} placeholder="Note details" />
                      <button type="button" className="secondary-btn" onClick={handleAddNote}>Save note</button>
                    </div>
                  </div>

                  <div className="panel-card compact-inner">
                    <div className="panel-header">
                      <h3>Appointment planner</h3>
                    </div>
                    <div className="stack-form compact-form">
                      <input type="date" value={appointmentForm.date} onChange={(event) => setAppointmentForm((current) => ({ ...current, date: event.target.value }))} />
                      <input type="time" value={appointmentForm.time} onChange={(event) => setAppointmentForm((current) => ({ ...current, time: event.target.value }))} />
                      <input value={appointmentForm.reason} onChange={(event) => setAppointmentForm((current) => ({ ...current, reason: event.target.value }))} placeholder="Appointment reason" />
                      <button type="button" className="secondary-btn" onClick={handleAddAppointment}>Schedule</button>
                    </div>
                  </div>

                  <div className="history-list">
                    {patientNotes.filter((note) => note.patientId === selectedPatient.id).slice(0, 6).map((note) => (
                      <div key={note.id} className="note-card">
                        <div className="note-head">
                          <strong>{note.title}</strong>
                          <small>{note.date}</small>
                        </div>
                        <p>{note.body}</p>
                      </div>
                    ))}
                    {clinic.appointments.filter((appt) => appt.patientId === selectedPatient.id).slice(0, 4).map((appt) => (
                      <div key={appt.id} className="note-card">
                        <div className="note-head">
                          <strong>{appt.reason}</strong>
                          <small>{appt.date} · {appt.time}</small>
                        </div>
                        <p>Status: {appt.status}</p>
                      </div>
                    ))}
                    {ledger.prescriptions.map((prescription) => (
                      <div key={prescription.id} className="history-item">
                        <div>
                          <strong>{prescription.date}</strong>
                          <small>{prescription.complaint}</small>
                        </div>
                        <div className="button-group">
                          <button type="button" onClick={() => {
                            setSelectedPrescriptionId(prescription.id)
                            setActiveTab('prescriptions')
                          }}>Open</button>
                          <button type="button" onClick={() => handleDuplicatePrescription(prescription)}>Duplicate</button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )
            })()}
          </section>
        )}

        {activeTab === 'visits' && (
          <section className="content-panel">
            <div className="panel-card">
              <div className="panel-header">
                <h3>Daily visit register</h3>
              </div>
              <div className="toolbar-box">
                <input type="date" value={selectedDate} onChange={(event) => setSelectedDate(event.target.value)} />
                <input placeholder="Search patient name or phone" value={searchTerm} onChange={(event) => setSearchTerm(event.target.value)} />
              </div>
              <div className="summary-row">
                <span className="pill">Visits on {selectedDate}: {selectedDateVisits.length}</span>
                <span className="pill">Filtered: {filteredVisits.length}</span>
              </div>
              <table className="table-list">
                <thead>
                  <tr>
                    <th>Patient</th>
                    <th>Date</th>
                    <th>Complaint</th>
                    <th>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredVisits
                    .filter((entry) => entry.date === selectedDate || !selectedDate)
                    .slice(0, 12)
                    .map((entry) => (
                      <tr key={entry.id}>
                        <td>{entry.patient?.name ?? 'Unknown patient'}</td>
                        <td>{entry.date}</td>
                        <td>{entry.complaint}</td>
                        <td className="table-actions">
                          <button type="button" onClick={() => {
                            setSelectedPatientId(entry.patientId)
                            setPaymentForm((current) => ({ ...current, patientId: entry.patientId }))
                            setActiveTab('patients')
                          }}>Open</button>
                        </td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
          </section>
        )}

        {activeTab === 'prescriptions' && (
          <section className="content-panel">
            <div className="two-col-layout">
              <div className="panel-card">
                <div className="panel-header">
                  <h3>Prescription form</h3>
                </div>
                <div className="stack-form">
                  <select value={draft.patientId} onChange={(event) => updateDraftField('patientId', event.target.value)}>
                    <option value="">Select patient</option>
                    {clinic.patients.map((patient) => (
                      <option key={patient.id} value={patient.id}>{patient.name}</option>
                    ))}
                  </select>
                  <input type="date" value={draft.date} onChange={(event) => updateDraftField('date', event.target.value)} />
                  <input placeholder="Chief complaint" value={draft.complaint} onChange={(event) => updateDraftField('complaint', event.target.value)} />
                  <textarea placeholder="Symptoms" value={draft.symptoms} onChange={(event) => updateDraftField('symptoms', event.target.value)} />
                  <textarea placeholder="Past history" value={draft.history} onChange={(event) => updateDraftField('history', event.target.value)} />
                  <textarea placeholder="Diagnosis / notes" value={draft.diagnosis} onChange={(event) => updateDraftField('diagnosis', event.target.value)} />

                  <label className="check-line"><input type="checkbox" checked={draft.hideNames} onChange={(event) => updateDraftField('hideNames', event.target.checked)} /> Privacy mode: hide real medicine names on patient-facing print</label>

                  <div className="line-form">
                    <select value={selectedMedicineId} onChange={(event) => setSelectedMedicineId(event.target.value)}>
                      <option value="">Choose medicine</option>
                      {clinic.medicines.map((medicine) => (
                        <option key={medicine.id} value={medicine.id}>{medicine.name}</option>
                      ))}
                    </select>
                    <button type="button" className="secondary-btn" onClick={addMedicineToDraft}>Add</button>
                  </div>

                  <div className="ingredients-list">
                    {draft.medicines.map((item) => (
                      <div key={item.id} className="ingredient-row">
                        <span>{item.medicineName}</span>
                        <button type="button" onClick={() => removeDraftMedicine(item.id)}>Remove</button>
                      </div>
                    ))}
                  </div>

                  <textarea placeholder="Instructions" value={draft.instructions} onChange={(event) => updateDraftField('instructions', event.target.value)} />
                  <input placeholder="Follow-up" value={draft.followup} onChange={(event) => updateDraftField('followup', event.target.value)} />
                  <input type="number" value={draft.consultFee} onChange={(event) => updateDraftField('consultFee', Number(event.target.value))} />
                  <label className="check-line"><input type="checkbox" checked={draft.showPrice} onChange={(event) => updateDraftField('showPrice', event.target.checked)} /> Show prices in print</label>
                  <label className="check-line"><input type="checkbox" checked={draft.hideNames} onChange={(event) => updateDraftField('hideNames', event.target.checked)} /> Hide medicine names</label>

                  <div className="button-row">
                    <button type="button" className="primary-btn" disabled={!!submitLockId} onClick={handleGeneratePrescription}>
                      {submitLockId ? 'Processing...' : 'Generate prescription'}
                    </button>
                    {selectedPrescription && (
                      <>
                        <button type="button" className="secondary-btn" onClick={() => handleDownloadPrescription(selectedPrescription)}>Download</button>
                        <button type="button" className="secondary-btn" onClick={() => handlePrintPrescription(selectedPrescription)}>Print</button>
                      </>
                    )}
                  </div>
                </div>
              </div>

              <div className="panel-card">
                <div className="panel-header">
                  <h3>Prescription history</h3>
                </div>
                <ul className="history-list compact">
                  {clinic.prescriptions.map((prescription) => (
                    <li key={prescription.id} className="history-item">
                      <div>
                        <strong>{patientMap.get(prescription.patientId)?.name ?? 'Unknown'}</strong>
                        <small>{prescription.date}</small>
                      </div>
                      <div className="button-group">
                        <button type="button" onClick={() => {
                          setSelectedPrescriptionId(prescription.id)
                          setDraft({ ...emptyDraft(), patientId: prescription.patientId, complaint: prescription.complaint, symptoms: prescription.symptoms, history: prescription.history, diagnosis: prescription.diagnosis, medicines: prescription.medicines, instructions: prescription.instructions, followup: prescription.followup, consultFee: prescription.consultFee, showPrice: prescription.showPrice, hideNames: prescription.hideNames, vitals: prescription.vitals, date: prescription.date })
                        }}>Edit</button>
                        <button type="button" className="secondary-btn" onClick={() => handleDuplicatePrescription(prescription)}>Duplicate</button>
                        <button type="button" className="secondary-btn" onClick={() => handleDownloadPrescription(prescription)}>Download</button>
                        <button type="button" className="secondary-btn" onClick={() => handlePrintPrescription(prescription)}>Print</button>
                      </div>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          </section>
        )}

        {activeTab === 'billing' && (
          <section className="content-panel">
            <div className="two-col-layout">
              <div className="panel-card">
                <div className="panel-header">
                  <h3>Outstanding ledger</h3>
                </div>
                <div className="stack-form">
                  <select value={paymentForm.patientId || selectedPatientId || ''} onChange={(event) => setPaymentForm((current) => ({ ...current, patientId: event.target.value }))}>
                    <option value="">Select patient</option>
                    {clinic.patients.map((patient) => (
                      <option key={patient.id} value={patient.id}>{patient.name}</option>
                    ))}
                  </select>
                  <input type="number" min="1" value={paymentForm.amount} onChange={(event) => setPaymentForm((current) => ({ ...current, amount: event.target.value }))} placeholder="Amount" />
                  <input value={paymentForm.note} onChange={(event) => setPaymentForm((current) => ({ ...current, note: event.target.value }))} placeholder="Payment note" />
                  <button type="button" className="primary-btn" onClick={handleCreatePayment}>Record payment</button>
                </div>
              </div>

              <div className="panel-card">
                <div className="panel-header">
                  <h3>Patient balances</h3>
                </div>
                <ul className="history-list compact">
                  {clinic.patients.map((patient) => {
                    const ledger = patientLedger(patient.id)
                    return (
                      <li key={patient.id} className="history-item">
                        <div>
                          <strong>{patient.name}</strong>
                          <small>{currency.format(ledger.balance)} outstanding</small>
                        </div>
                        <button type="button" onClick={() => {
                          setSelectedPatientId(patient.id)
                          setPaymentForm((current) => ({ ...current, patientId: patient.id }))
                          setActiveTab('patients')
                        }}>Open</button>
                      </li>
                    )
                  })}
                </ul>
              </div>
            </div>

            <div className="panel-card">
              <div className="panel-header">
                <h3>Follow-up queue</h3>
              </div>
              <div className="stack-form compact-form">
                <select value={followUpForm.patientId} onChange={(event) => setFollowUpForm((current) => ({ ...current, patientId: event.target.value }))}>
                  <option value="">Select patient</option>
                  {clinic.patients.map((patient) => (
                    <option key={patient.id} value={patient.id}>{patient.name}</option>
                  ))}
                </select>
                <input type="date" value={followUpForm.date} onChange={(event) => setFollowUpForm((current) => ({ ...current, date: event.target.value }))} />
                <input value={followUpForm.note} onChange={(event) => setFollowUpForm((current) => ({ ...current, note: event.target.value }))} placeholder="Follow-up note" />
                <button type="button" className="primary-btn" onClick={handleAddFollowUp}>Add follow-up</button>
              </div>
              <ul className="history-list compact">
                {clinic.followUps.map((item) => (
                  <li key={item.id} className="history-item">
                    <div>
                      <strong>{patientMap.get(item.patientId)?.name ?? 'Unknown patient'}</strong>
                      <small>{item.date}</small>
                    </div>
                    <div className="button-group">
                      <span className={item.status === 'done' ? 'pill success' : 'pill'}>{item.status}</span>
                      <button type="button" onClick={() => handleToggleFollowUp(item.id)}>{item.status === 'done' ? 'Reopen' : 'Done'}</button>
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          </section>
        )}

        {activeTab === 'diet' && (
          <section className="content-panel">
            <div className="two-col-layout">
              <div className="panel-card">
                <div className="panel-header">
                  <h3>Assign diet chart</h3>
                </div>
                <div className="stack-form">
                  <select value={dietForm.patientId} onChange={(event) => setDietForm((current) => ({ ...current, patientId: event.target.value }))}>
                    <option value="">Select patient</option>
                    {clinic.patients.map((patient) => (
                      <option key={patient.id} value={patient.id}>{patient.name}</option>
                    ))}
                  </select>
                  <input placeholder="Chart title" value={dietForm.title} onChange={(event) => setDietForm((current) => ({ ...current, title: event.target.value }))} />
                  <textarea placeholder="Diet chart details" value={dietForm.details} onChange={(event) => setDietForm((current) => ({ ...current, details: event.target.value }))} />
                  <button type="button" className="primary-btn" onClick={handleAddDietChart}>Assign chart</button>
                </div>
              </div>

              <div className="panel-card">
                <div className="panel-header">
                  <h3>Diet history</h3>
                </div>
                <ul className="history-list compact">
                  {clinic.dietCharts.map((chart) => (
                    <li key={chart.id} className="history-item">
                      <div>
                        <strong>{chart.title}</strong>
                        <small>{patientMap.get(chart.patientId)?.name ?? 'Unknown patient'} · {chart.date}</small>
                      </div>
                      <span>{chart.details}</span>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          </section>
        )}

        {activeTab === 'bp' && (
          <section className="content-panel">
            <div className="two-col-layout">
              <div className="panel-card">
                <div className="panel-header">
                  <h3>BP monitoring</h3>
                </div>
                <div className="stack-form">
                  <select value={bpForm.patientId} onChange={(event) => setBpForm((current) => ({ ...current, patientId: event.target.value }))}>
                    <option value="">Select patient</option>
                    {clinic.patients.map((patient) => (
                      <option key={patient.id} value={patient.id}>{patient.name}</option>
                    ))}
                  </select>
                  <input type="date" value={bpForm.date} onChange={(event) => setBpForm((current) => ({ ...current, date: event.target.value }))} />
                  <select value={bpForm.time} onChange={(event) => setBpForm((current) => ({ ...current, time: event.target.value }))}>
                    <option>Morning</option>
                    <option>Afternoon</option>
                    <option>Evening</option>
                  </select>
                  <input placeholder="BP value e.g. 120/80" value={bpForm.value} onChange={(event) => setBpForm((current) => ({ ...current, value: event.target.value }))} />
                  <input placeholder="Note" value={bpForm.note} onChange={(event) => setBpForm((current) => ({ ...current, note: event.target.value }))} />
                  <button type="button" className="primary-btn" onClick={handleAddBPReading}>Save reading</button>
                </div>
              </div>

              <div className="panel-card">
                <div className="panel-header">
                  <h3>Readings log</h3>
                </div>
                <ul className="history-list compact">
                  {clinic.bpReadings.map((reading) => (
                    <li key={reading.id} className="history-item">
                      <div>
                        <strong>{patientMap.get(reading.patientId)?.name ?? 'Unknown patient'}</strong>
                        <small>{reading.date} · {reading.time}</small>
                      </div>
                      <span>{reading.value} · {reading.note}</span>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          </section>
        )}

        {activeTab === 'sugar' && (
          <section className="content-panel">
            <div className="two-col-layout">
              <div className="panel-card">
                <div className="panel-header">
                  <h3>Sugar monitoring</h3>
                </div>
                <div className="stack-form">
                  <select value={sugarForm.patientId} onChange={(event) => setSugarForm((current) => ({ ...current, patientId: event.target.value }))}>
                    <option value="">Select patient</option>
                    {clinic.patients.map((patient) => (
                      <option key={patient.id} value={patient.id}>{patient.name}</option>
                    ))}
                  </select>
                  <input type="date" value={sugarForm.date} onChange={(event) => setSugarForm((current) => ({ ...current, date: event.target.value }))} />
                  <select value={sugarForm.time} onChange={(event) => setSugarForm((current) => ({ ...current, time: event.target.value }))}>
                    <option>Fasting</option>
                    <option>Before meal</option>
                    <option>After meal</option>
                    <option>Random</option>
                  </select>
                  <input placeholder="Sugar value e.g. 96 mg/dL" value={sugarForm.value} onChange={(event) => setSugarForm((current) => ({ ...current, value: event.target.value }))} />
                  <input placeholder="Context" value={sugarForm.context} onChange={(event) => setSugarForm((current) => ({ ...current, context: event.target.value }))} />
                  <button type="button" className="primary-btn" onClick={handleAddSugarReading}>Save reading</button>
                </div>
              </div>

              <div className="panel-card">
                <div className="panel-header">
                  <h3>Sugar log</h3>
                </div>
                <ul className="history-list compact">
                  {clinic.sugarReadings.map((reading) => (
                    <li key={reading.id} className="history-item">
                      <div>
                        <strong>{patientMap.get(reading.patientId)?.name ?? 'Unknown patient'}</strong>
                        <small>{reading.date} · {reading.time}</small>
                      </div>
                      <span>{reading.value} · {reading.context}</span>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          </section>
        )}

        {activeTab === 'medicines' && (
          <section className="content-panel">
            <div className="two-col-layout">
              <div className="panel-card">
                <div className="panel-header">
                  <h3>Add medicine</h3>
                </div>
                <div className="stack-form">
                  <input placeholder="Medicine name" value={medicineDraft.name} onChange={(event) => setMedicineDraft((current) => ({ ...current, name: event.target.value }))} />
                  <select value={medicineDraft.form} onChange={(event) => setMedicineDraft((current) => ({ ...current, form: event.target.value }))}>
                    <option value="Drops">Drops</option>
                    <option value="Tablet">Tablet</option>
                    <option value="Capsule">Capsule</option>
                    <option value="Powder">Powder</option>
                    <option value="Syrup">Syrup</option>
                  </select>
                  <input type="number" placeholder="Price" value={medicineDraft.price} onChange={(event) => setMedicineDraft((current) => ({ ...current, price: event.target.value }))} />
                  <button type="button" className="primary-btn" onClick={handleAddMedicine}>Save medicine</button>
                </div>
              </div>

              <div className="panel-card">
                <div className="panel-header">
                  <h3>Medicine catalog</h3>
                  <div className="button-group">
                    <button type="button" className="secondary-btn" onClick={handleDownloadMedicineReference}>Download sheet</button>
                    <button type="button" className="secondary-btn" onClick={handlePrintMedicineReference}>Print</button>
                  </div>
                </div>
                <ul className="medicine-list">
                  {medicineReferenceRows.map((medicine) => (
                    <li key={medicine.id}>
                      <div>
                        <strong>{medicine.code} — {medicine.name}</strong>
                        <small>{medicine.form}</small>
                      </div>
                      <input
                        type="number"
                        value={medicine.price}
                        onChange={(event) => {
                          const newPrice = Number(event.target.value) || 0
                          setClinic((current) => ({
                            ...current,
                            medicines: current.medicines.map((entry) =>
                              entry.id === medicine.id ? { ...entry, price: newPrice } : entry,
                            ),
                          }))
                        }}
                      />
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          </section>
        )}
      </main>
    </div>
  )
}

export default App
