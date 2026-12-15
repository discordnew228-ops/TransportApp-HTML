/*
 * Модель системы «Городской транспорт».
 * Классы повторяют классы C++-программы из лабораторной работы 7
 * (Time, Transport, MovementSchedule, Stop, Route, User, Database, AuthService),
 * поэтому поведение веб-версии совпадает с поведением консольной.
 */
'use strict';

// ---------------------------------------------------------------- Time
const MINUTES_PER_DAY = 24 * 60;

// «Время»: хранит время суток в минутах от полуночи
class Time {
    constructor(minutes = 0) {
        // Приводим значение к диапазону [0; 1439], в том числе для отрицательных минут
        this.minutes = ((minutes % MINUTES_PER_DAY) + MINUTES_PER_DAY) % MINUTES_PER_DAY;
    }

    // Разбирает строку формата "ЧЧ:ММ". Возвращает Time или null, если строка некорректна
    static parse(text) {
        if (typeof text !== 'string' || !/^[0-9]{2}:[0-9]{2}$/.test(text)) {
            return null;
        }
        const hours = Number(text.slice(0, 2));
        const minutes = Number(text.slice(3, 5));
        if (hours > 23 || minutes > 59) {
            return null;
        }
        return new Time(hours * 60 + minutes);
    }

    // Возвращает новый объект: исходное время не изменяется
    shifted(delta) {
        return new Time(this.minutes + delta);
    }

    minutesSince(other) {
        return this.minutes - other.minutes;
    }

    toString() {
        const twoDigits = (v) => (v < 10 ? '0' : '') + v;
        return twoDigits(Math.floor(this.minutes / 60)) + ':' + twoDigits(this.minutes % 60);
    }
}

// ------------------------------------------------------------ TransportType
const TransportType = Object.freeze({
    BUS: 'bus',
    TROLLEYBUS: 'trolleybus',
    TRAM: 'tram',
});

const TRANSPORT_NAMES = {
    [TransportType.BUS]: 'автобус',
    [TransportType.TROLLEYBUS]: 'троллейбус',
    [TransportType.TRAM]: 'трамвай',
};

// Название вида транспорта для вывода пользователю
function transportName(type) {
    return TRANSPORT_NAMES[type];
}

// ---------------------------------------------------------------- Transport
// «Транспорт» — базовый класс транспортного средства
class Transport {
    constructor(boardNumber, capacity) {
        this.boardNumber = boardNumber;
        this.capacity = capacity;
    }

    getType() {
        throw new Error('Метод getType должен быть переопределён');
    }

    // Общая часть описания: вид, бортовой номер и число мест
    getDescription() {
        return transportName(this.getType()) + ' ' + this.boardNumber + ', мест: ' + this.capacity;
    }
}

class Bus extends Transport {
    constructor(boardNumber, capacity, fuelType) {
        super(boardNumber, capacity);
        this.fuelType = fuelType;
    }
    getType() { return TransportType.BUS; }
    getDescription() { return super.getDescription() + ', топливо: ' + this.fuelType; }
}

class Trolleybus extends Transport {
    constructor(boardNumber, capacity, autonomousRange) {
        super(boardNumber, capacity);
        this.autonomousRange = autonomousRange;
    }
    getType() { return TransportType.TROLLEYBUS; }
    getDescription() {
        return super.getDescription() + ', автономный ход: ' + this.autonomousRange + ' км';
    }
}

class Tram extends Transport {
    constructor(boardNumber, capacity, carCount) {
        super(boardNumber, capacity);
        this.carCount = carCount;
    }
    getType() { return TransportType.TRAM; }
    getDescription() { return super.getDescription() + ', вагонов: ' + this.carCount; }
}

// --------------------------------------------------------- MovementSchedule
// «ГрафикДвижения» — базовый класс: сдвиги рейсов относительно первого
class MovementSchedule {
    tripShifts() { throw new Error('Метод tripShifts должен быть переопределён'); }
    describe() { throw new Error('Метод describe должен быть переопределён'); }
}

// «ПоИнтервалу»: рейсы через равные промежутки времени
class IntervalSchedule extends MovementSchedule {
    constructor(interval, tripCount) {
        super();
        this.interval = interval;
        this.tripCount = tripCount;
    }

    // Сдвиги кратны интервалу: 0, interval, 2*interval, ...
    tripShifts() {
        const shifts = [];
        for (let i = 0; i < this.tripCount; i++) {
            shifts.push(i * this.interval);
        }
        return shifts;
    }

    describe() { return 'по интервалу: каждые ' + this.interval + ' мин'; }
}

// «ПоРасписанию»: рейсы в заданные моменты времени
class Timetable extends MovementSchedule {
    constructor(departures) {
        super();
        this.departures = departures;
    }

    // Сдвиг каждого рейса отсчитывается от первого отправления
    tripShifts() {
        if (this.departures.length === 0) {
            return [];
        }
        const first = this.departures[0];
        return this.departures.map((departure) => departure.minutesSince(first));
    }

    describe() { return 'по расписанию, рейсов: ' + this.departures.length; }
}

// ------------------------------------------------------------- Stop, Route
// «Остановка»: название и время прибытия первого рейса
class Stop {
    constructor(name, arrival) {
        this.name = name;
        this.arrival = arrival;
    }
}

// «Маршрут»: остановки, назначенный транспорт и график движения
class Route {
    constructor(number, type, schedule) {
        this.number = number;
        this.type = type;
        this.schedule = schedule;
        this.stops = [];
        this.transports = [];
    }

    addStop(name, arrival) {
        this.stops.push(new Stop(name, arrival));
    }

    // Удаляет остановку; false, если номер вне диапазона
    removeStop(index) {
        if (!Number.isInteger(index) || index < 0 || index >= this.stops.length) {
            return false;
        }
        this.stops.splice(index, 1);
        return true;
    }

    // Меняет время прибытия на остановке; false, если остановки нет
    setArrivalTime(index, arrival) {
        if (!Number.isInteger(index) || index < 0 || index >= this.stops.length) {
            return false;
        }
        this.stops[index].arrival = arrival;
        return true;
    }

    // На маршрут назначается только транспорт того же вида
    assignTransport(transport) {
        if (!transport || transport.getType() !== this.type) {
            return false;
        }
        this.transports.push(transport);
        return true;
    }

    // Время прибытия на остановку для всех рейсов:
    // время первого рейса, сдвинутое на сдвиг каждого рейса графика
    getArrivals(index) {
        if (!Number.isInteger(index) || index < 0 || index >= this.stops.length) {
            return [];
        }
        return this.schedule.tripShifts().map((shift) => this.stops[index].arrival.shifted(shift));
    }
}

// ------------------------------------------------------------------- Users
class User {
    constructor(login, password) {
        this.login = login;
        this.password = password;
    }

    checkPassword(password) {
        return password === this.password;
    }

    getRole() { throw new Error('Метод getRole должен быть переопределён'); }
}

// «Пассажир»: только просмотр маршрутов, остановок и времени прибытия
class Passenger extends User {
    getRole() { return 'пассажир'; }
    canEdit() { return false; }
}

// «Диспетчер»: всё, что может пассажир, и редактирование расписания
class Dispatcher extends Passenger {
    getRole() { return 'диспетчер'; }
    canEdit() { return true; }

    // Время меняется, только если строка корректна и остановка существует
    changeArrivalTime(route, index, text) {
        const time = Time.parse(text);
        return time !== null && route.setArrivalTime(index, time);
    }

    removeStop(route, index) {
        return route.removeStop(index);
    }
}

// ---------------------------------------------------------------- Database
// «БазаДанных»: в учебной версии данные хранятся в памяти
class Database {
    constructor() {
        this.users = [];
        this.routes = [];
        this.transports = [];
    }

    // Заполняет базу демонстрационными данными: два пользователя,
    // четыре транспортных средства и четыре маршрута
    fillDemoData() {
        this.users.push(new Passenger('passenger', '1111'));
        this.users.push(new Dispatcher('dispatcher', '2222'));

        this.transports = [
            new Bus('A-101', 90, 'дизель'),
            new Bus('A-102', 90, 'газ'),
            new Trolleybus('T-201', 100, 15),
            new Tram('TM-301', 180, 3),
        ];
        const min = (h, m = 0) => new Time(h * 60 + m);

        // Автобус №1: движение по интервалу (каждые 12 мин)
        const bus1 = new Route(1, TransportType.BUS, new IntervalSchedule(12, 40));
        bus1.addStop('Центральная площадь', min(8, 12));
        bus1.addStop('Улица Садовая', min(8, 15));
        bus1.addStop('Проспект Мира', min(8, 18));
        bus1.addStop('Площадь Победы', min(8, 22));
        bus1.addStop('Улица Лесная', min(8, 26));
        bus1.addStop('Автовокзал', min(8, 30));
        bus1.assignTransport(this.transports[0]);

        // Автобус №2: движение по расписанию (список отправлений)
        const bus2 = new Route(2, TransportType.BUS,
            new Timetable([min(7), min(7, 40), min(9), min(12)]));
        bus2.addStop('Автовокзал', min(7));
        bus2.addStop('Парк', min(7, 9));
        bus2.addStop('Университет', min(7, 17));
        bus2.assignTransport(this.transports[1]);

        // Троллейбус №1 (по интервалу)
        const trolley = new Route(1, TransportType.TROLLEYBUS, new IntervalSchedule(10, 50));
        trolley.addStop('Вокзал', min(6, 30));
        trolley.addStop('Центральная площадь', min(6, 38));
        trolley.assignTransport(this.transports[2]);

        // Трамвай №1 (по интервалу)
        const tram = new Route(1, TransportType.TRAM, new IntervalSchedule(15, 30));
        tram.addStop('Депо', min(6));
        tram.addStop('Рынок', min(6, 7));
        tram.assignTransport(this.transports[3]);

        this.routes.push(bus1, bus2, trolley, tram);
    }

    // Возвращает пользователя с заданным логином или null
    findUser(login) {
        return this.users.find((user) => user.login === login) || null;
    }

    // Возвращает все маршруты указанного вида транспорта
    findRoutes(type) {
        return this.routes.filter((route) => route.type === type);
    }
}

// -------------------------------------------------------------- AuthService
// «Авторизация»: три попытки ввода, затем временная блокировка
class AuthService {
    // now — источник текущего времени в миллисекундах (подменяется в тестах)
    constructor(database, now = () => Date.now()) {
        this.database = database;
        this.now = now;
        this.failedAttempts = 0;
        this.blockedUntil = 0;
    }

    static get MAX_ATTEMPTS() { return 3; }
    static get BLOCK_SECONDS() { return 30; }

    // Проверяет логин и пароль. Возвращает пользователя или null
    // при ошибке и при активной блокировке.
    login(login, password) {
        if (this.isBlocked()) {
            return null;
        }
        const user = this.database.findUser(login);
        if (user && user.checkPassword(password)) {
            this.failedAttempts = 0; // успешный вход сбрасывает счётчик ошибок
            return user;
        }
        // Третья подряд ошибка включает блокировку на BLOCK_SECONDS секунд
        this.failedAttempts++;
        if (this.failedAttempts >= AuthService.MAX_ATTEMPTS) {
            this.blockedUntil = this.now() + AuthService.BLOCK_SECONDS * 1000;
            this.failedAttempts = 0;
        }
        return null;
    }

    isBlocked() {
        return this.now() < this.blockedUntil;
    }

    // Сколько секунд осталось до конца блокировки (округление вверх)
    secondsLeft() {
        return this.isBlocked() ? Math.ceil((this.blockedUntil - this.now()) / 1000) : 0;
    }

    attemptsLeft() {
        return AuthService.MAX_ATTEMPTS - this.failedAttempts;
    }
}

// Для проверки модели в Node.js; в браузере объекта module нет
if (typeof module !== 'undefined' && module.exports) {
    module.exports = {
        Time, TransportType, transportName, Transport, Bus, Trolleybus, Tram,
        IntervalSchedule, Timetable, Stop, Route, User, Passenger, Dispatcher,
        Database, AuthService,
    };
}
