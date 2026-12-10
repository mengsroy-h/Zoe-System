import { Modal } from './Modal';
import { onAct } from '../../actions';

export function NextStepModal() {
    return (
        <Modal id="nextStepModal">
            <div className="modal-content">
                <h3>✅ ភ្ជាប់ហាងរួច!</h3>
                <p className="next-step-lead">ជំហានបន្ទាប់ ៖ ភ្ជាប់ <b>ZTO</b> ➜ ពេលស្កេន App បំពេញលេខទូរស័ព្ទ និង COD/DOD ដោយខ្លួនឯង។</p>
                <ol className="next-step-list">
                    <li>ចុច «🔐 ភ្ជាប់ ZTO ឥឡូវ» ហើយវាយ PIN</li>
                    <li>ទូរស័ព្ទទី១ ៖ Login គណនី ZTO</li>
                    <li>ទូរស័ព្ទផ្សេង ៖ ចុច «🏪 ប្រើ Login ZTO របស់ហាង»</li>
                </ol>
                <p className="next-step-note">ប្រើ Google Sheet ឬមិនប្រើ ZTO? ធ្វើពេលក្រោយតាម ☰ ➜ ការតភ្ជាប់ និងទិន្នន័យ ➜ API ស្វែងរកអតិថិជន។</p>
                <div className="modal-btns">
                    <button className="btn-confirm" id="nextStepZtoBtn" onClick={onAct("startNextStepZto")}>🔐 ភ្ជាប់ ZTO ឥឡូវ</button>
                    <button className="btn-cancel" onClick={onAct("closeModal", { args: ["nextStepModal"] })}>ពេលក្រោយ</button>
                </div>
            </div>
        </Modal>
    );
}
