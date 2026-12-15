/*
 * Интерфейс приложения «Городской транспорт».
 * Работает поверх классов из model.js. Повторяет сценарии консольной версии:
 * вход с блокировкой, выбор вида транспорта и маршрута, просмотр остановок,
 * для диспетчера: изменение времени прибытия и удаление остановки.
 */
(function () {
    'use strict';

    const database = new Database();
    database.fillDemoData();
    const auth = new AuthService(database);

    // Состояние интерфейса
    const state = {
        user: null,        // вошедший пользователь
        type: null,        // выбранный вид транспорта
        route: null,       // выбранный маршрут
        status: null,      // сообщение диспетчеру: { kind: 'ok' | 'error', text }
        invalidStop: -1,   // номер остановки с некорректным временем
        invalidText: '',   // введённое некорректное значение
    };

    const app = document.getElementById('app');
    const session = document.getElementById('session');
    let blockTimer = null;

    const TYPE_LIST = [
        { type: TransportType.BUS, title: 'Автобус' },
        { type: TransportType.TROLLEYBUS, title: 'Троллейбус' },
        { type: TransportType.TRAM, title: 'Трамвай' },
    ];

    // Создаёт элемент DOM. Тексты задаются через textContent, поэтому
    // любые данные безопасно выводятся на страницу.
    function el(tag, props, ...children) {
        const node = document.createElement(tag);
        for (const [key, value] of Object.entries(props || {})) {
            if (value === null || value === undefined || value === false) continue;
            if (key === 'class') node.className = value;
            else if (key === 'text') node.textContent = value;
            else if (key.startsWith('on')) node.addEventListener(key.slice(2), value);
            else node.setAttribute(key, value === true ? '' : String(value));
        }
        for (const child of children.flat()) {
            if (child !== null && child !== undefined && child !== false) node.append(child);
        }
        return node;
    }

    function stopBlockTimer() {
        if (blockTimer !== null) {
            clearInterval(blockTimer);
            blockTimer = null;
        }
    }

    // ------------------------------------------------------------ Вход
    function renderLogin() {
        stopBlockTimer();
        session.replaceChildren();

        const message = el('div', { class: 'msg', id: 'login-msg', role: 'alert' });
        const loginInput = el('input', { type: 'text', id: 'login', autocomplete: 'off', spellcheck: 'false' });
        const passwordInput = el('input', { type: 'password', id: 'password', autocomplete: 'off' });
        const submit = el('button', { type: 'submit', class: 'primary', text: 'Войти' });

        const form = el('form', { novalidate: true },
            el('div', { class: 'field' }, el('label', { for: 'login', text: 'Логин' }), loginInput),
            el('div', { class: 'field' }, el('label', { for: 'password', text: 'Пароль' }), passwordInput),
            submit,
            message);

        // Блокировка ввода после трёх неверных попыток
        function refreshBlock() {
            const blocked = auth.isBlocked();
            loginInput.disabled = blocked;
            passwordInput.disabled = blocked;
            submit.disabled = blocked;
            if (blocked) {
                message.className = 'msg error';
                message.textContent = 'Ввод временно заблокирован. Подождите ' + auth.secondsLeft() + '\u00a0с.';
            } else if (blockTimer !== null) {
                stopBlockTimer();
                message.className = 'msg info';
                message.textContent = 'Блокировка снята. Можно вводить данные снова.';
                loginInput.focus();
            }
        }

        form.addEventListener('submit', (event) => {
            event.preventDefault();
            if (auth.isBlocked()) {
                refreshBlock();
                return;
            }
            const login = loginInput.value;
            if (login === '') {
                message.className = 'msg error';
                message.textContent = 'Введите логин.';
                loginInput.focus();
                return;
            }
            const user = auth.login(login, passwordInput.value);
            if (user) {
                state.user = user;
                state.type = null;
                state.route = null;
                state.status = null;
                renderMain();
                return;
            }
            passwordInput.value = '';
            if (auth.isBlocked()) {
                refreshBlock();
                blockTimer = setInterval(refreshBlock, 250);
            } else {
                message.className = 'msg error';
                message.textContent = 'Неверные данные. Осталось попыток: ' + auth.attemptsLeft();
                passwordInput.focus();
            }
        });

        const hint = el('div', { class: 'hint' },
            'Учётные записи для проверки:',
            el('ul', null,
                el('li', null, 'пассажир: ', el('code', { text: 'passenger' }), ' / ', el('code', { text: '1111' })),
                el('li', null, 'диспетчер: ', el('code', { text: 'dispatcher' }), ' / ', el('code', { text: '2222' }))));

        app.replaceChildren(el('section', { class: 'card login' }, el('h1', { text: 'Вход в систему' }), form, hint));

        // Если блокировка ещё действует (например, после выхода из системы)
        if (auth.isBlocked()) {
            refreshBlock();
            blockTimer = setInterval(refreshBlock, 250);
        } else {
            loginInput.focus();
        }
    }

    // ------------------------------------------------------- Главный экран
    function renderSession() {
        session.replaceChildren(
            el('span', null, 'Вы вошли как ', el('strong', { text: state.user.getRole() })),
            el('button', { type: 'button', text: 'Выйти', onclick: logout }));
    }

    function logout() {
        state.user = null;
        state.type = null;
        state.route = null;
        state.status = null;
        state.invalidStop = -1;
        renderLogin();
    }

    function selectType(type) {
        state.type = type;
        state.route = null;
        state.status = null;
        state.invalidStop = -1;
        renderMain();
    }

    function selectRoute(route) {
        state.route = route;
        state.status = null;
        state.invalidStop = -1;
        renderMain();
        document.getElementById('detail').scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }

    function renderMain() {
        renderSession();

        // Шаг 1: вид транспорта
        const typeButtons = el('div', { class: 'types', role: 'group', 'aria-label': 'Вид транспорта' },
            TYPE_LIST.map((item) => el('button', {
                type: 'button',
                class: 'type-btn',
                'data-type': item.type,
                'aria-pressed': String(state.type === item.type),
                text: item.title,
                onclick: () => selectType(item.type),
            })));

        // Шаг 2: список маршрутов выбранного вида
        let routesBlock;
        if (state.type === null) {
            routesBlock = el('p', { class: 'muted', text: 'Сначала выберите вид транспорта.' });
        } else {
            const routes = database.findRoutes(state.type);
            routesBlock = routes.length === 0
                ? el('p', { class: 'muted', text: 'Маршрутов этого вида нет.' })
                : el('ul', { class: 'routes' }, routes.map((route) => el('li', null,
                    el('button', {
                        type: 'button',
                        class: 'route-btn',
                        'aria-pressed': String(state.route === route),
                        onclick: () => selectRoute(route),
                    },
                    el('span', { class: 'route-title', text: 'Маршрут ' + route.number }),
                    el('span', { class: 'route-sub', text: 'Остановок: ' + route.stops.length + ' · ' + route.schedule.describe() })))));
        }

        const left = el('aside', { class: 'card' },
            el('h2', { class: 'step-title' }, el('span', { class: 'step-num', text: '1' }), 'Вид транспорта'),
            typeButtons,
            el('h2', { class: 'step-title' }, el('span', { class: 'step-num', text: '2' }), 'Маршрут'),
            routesBlock);

        const right = el('section', { class: 'card', id: 'detail', 'aria-live': 'polite' }, renderDetail());

        app.replaceChildren(el('div', { class: 'layout' }, left, right));
    }

    // Шаг 3: остановки и время прибытия выбранного маршрута
    function renderDetail() {
        const route = state.route;
        const title = el('h2', { class: 'step-title' }, el('span', { class: 'step-num', text: '3' }), 'Остановки и время прибытия');
        if (!route) {
            return [title, el('p', { class: 'empty', text: 'Выберите маршрут слева, чтобы увидеть остановки и время прибытия.' })];
        }

        const canEdit = state.user.canEdit();

        const head = el('div', { class: 'detail-head' },
            el('h3', { text: 'Маршрут ' + route.number }),
            el('span', { class: 'badge', 'data-type': route.type, text: transportName(route.type) }));

        const subtitle = el('p', { class: 'muted', text: 'Движение ' + route.schedule.describe() });

        const vehicles = el('ul', { class: 'vehicles' },
            route.transports.map((transport) => el('li', { text: transport.getDescription() })));

        const status = state.status
            ? el('div', { class: 'msg ' + state.status.kind, role: 'status', text: state.status.text })
            : null;

        let tableBlock;
        if (route.stops.length === 0) {
            tableBlock = el('p', { class: 'empty', text: 'На маршруте нет остановок.' });
        } else {
            const headCells = [
                el('th', { scope: 'col', text: '№' }),
                el('th', { scope: 'col', text: 'Остановка' }),
                el('th', { scope: 'col', text: 'Прибытие' }),
            ];
            if (canEdit) headCells.push(el('th', { scope: 'col', text: 'Время первого рейса' }));

            const rows = route.stops.map((stop, index) => {
                const cells = [
                    el('td', { class: 'num', text: String(index + 1) }),
                    el('td', { text: stop.name }),
                    // Показываем не более четырёх ближайших рейсов
                    el('td', null, el('div', { class: 'times' },
                        route.getArrivals(index).slice(0, 4).map((time) => el('span', { class: 'time-chip', text: time.toString() })))),
                ];
                if (canEdit) cells.push(el('td', null, renderEditor(route, stop, index)));
                return el('tr', null, cells);
            });

            tableBlock = el('div', { class: 'table-wrap' },
                el('table', null,
                    el('caption', { class: 'sr-only', text: 'Остановки маршрута ' + route.number }),
                    el('thead', null, el('tr', null, headCells)),
                    el('tbody', null, rows)));
        }

        return [title, head, subtitle, vehicles, status, tableBlock];
    }

    // Поле изменения времени и кнопка удаления остановки (только диспетчер)
    function renderEditor(route, stop, index) {
        const invalid = state.invalidStop === index;
        const input = el('input', {
            type: 'text',
            value: invalid ? state.invalidText : stop.arrival.toString(),
            maxlength: '5',
            inputmode: 'numeric',
            placeholder: 'ЧЧ:ММ',
            autocomplete: 'off',
            'aria-label': 'Новое время прибытия на остановку «' + stop.name + '» (ЧЧ:ММ)',
            'aria-invalid': invalid ? 'true' : null,
        });

        const save = () => {
            const text = input.value;
            if (state.user.changeArrivalTime(route, index, text)) {
                state.invalidStop = -1;
                state.status = { kind: 'ok', text: 'Изменения сохранены и видны пассажирам.' };
            } else {
                // Некорректное значение выделяется красным, время не меняется
                state.invalidStop = index;
                state.invalidText = text;
                state.status = { kind: 'error', text: 'Некорректное время: «' + text + '». Операция не выполнена. Введите время в формате ЧЧ:ММ.' };
            }
            renderMain();
        };

        input.addEventListener('keydown', (event) => {
            if (event.key === 'Enter') save();
        });

        const remove = () => {
            if (!window.confirm('Удалить остановку «' + stop.name + '»?')) return;
            if (state.user.removeStop(route, index)) {
                state.invalidStop = -1;
                state.status = { kind: 'ok', text: 'Остановка «' + stop.name + '» удалена. Изменения видны пассажирам.' };
            } else {
                state.status = { kind: 'error', text: 'Остановка не удалена.' };
            }
            renderMain();
        };

        return el('div', { class: 'edit' },
            input,
            el('button', { type: 'button', text: 'Сохранить', onclick: save }),
            el('button', { type: 'button', class: 'danger', text: 'Удалить', onclick: remove }));
    }

    renderLogin();
})();
