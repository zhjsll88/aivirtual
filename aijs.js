(function () {
    // ===== 获取页面元素 =====
    const personInput = document.getElementById('inputPhoto');      // 真人全身照片文件框
    const outfitInput = document.getElementById('inputOutfit');    // 服装照片文件框
    const chatBody = document.getElementById('chatBody');            // 聊天记录框
    const sendBtn = document.getElementById('sendBtn');              // 发送按钮
    const btnPhoto = document.getElementById('btnPhoto');
    const btnOutfit = document.getElementById('btnOutfit');
    const toolPhoto = document.getElementById('toolPhoto');
    const toolOutfit = document.getElementById('toolOutfit');
    const thumbPhoto = document.getElementById('thumbPhoto');
    const thumbOutfit = document.getElementById('thumbOutfit');
    const modalMask = document.getElementById('modalMask');          // 弹出层
    const modalList = document.getElementById('modalList');
    const modalCancel = document.getElementById('modalCancel');
    const modalOk = document.getElementById('modalOk');
    const paywallMask = document.getElementById('paywallMask');        // 付款解锁弹层
    const paywallQrImg = document.getElementById('paywallQrImg');
    const paywallCountdown = document.getElementById('paywallCountdown');

    // ===== 图片放大预览弹层元素 =====
    const imgLightbox = document.getElementById('imgLightbox');
    const imgLightboxImg = document.getElementById('imgLightboxImg');
    const imgLightboxClose = document.getElementById('imgLightboxClose');

    // ===== 状态变量 =====
    let personFile = null;       // 用户上传的真人全身照片
    let clothingFile = null;     // 用户上传的服装照片
    let task_id = null;          // 接口返回的 task_id
    let pollTimer = null;        // 任务状态轮询定时器
    let activeStatusBox = null;  // 当前轮询状态框（新一轮请求时重新创建）
    let paywallTimer = null;      // 付款解锁倒计时定时器

    // 收款二维码地址：上线前替换为自己的微信收款二维码图片地址
    const PAYWALL_QR_URL = "pay.png";
    const UNLOCK_SECONDS = 60;   // 锁定虚化时长（秒）

    // 请求地址
    const API_URL = 'https://route.showapi.com/flow/execute/6a30dddb3c51f28612006569?appKey=f078EB4BEBDA4f998912362aAC898A82';

    // 将 File 对象读取为 DataURL（用于缩略图预览与聊天记录展示）
    function readFileAsDataURL(file) {
        return new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(reader.result);
            reader.onerror = () => reject(reader.error);
            reader.readAsDataURL(file);
        });
    }

    // 将 File 对象读取为纯 base64 字符串（去掉 data:...;base64, 前缀，用于接口提交）
    function readFileAsBase64(file) {
        return new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => {
                const dataUrl = reader.result;
                const commaIndex = dataUrl.indexOf(',');
                const base64 = commaIndex >= 0 ? dataUrl.slice(commaIndex + 1) : dataUrl;
                resolve(base64);
            };
            reader.onerror = () => reject(reader.error);
            reader.readAsDataURL(file);
        });
    }

    // 绑定文件选择：保存文件、更新缩略图预览
    function bindPhoto(input, toolEl, thumbEl, setFile) {
        input.addEventListener('change', async () => {
            const file = input.files && input.files[0];
            if (!file) return;
            setFile(file);
            toolEl.classList.add('has-file');
            try {
                const dataUrl = await readFileAsDataURL(file);
                thumbEl.innerHTML = '';
                const img = document.createElement('img');
                img.src = dataUrl;
                thumbEl.appendChild(img);
            } catch (err) {
                console.error('图片读取失败：', err);
            }
        });
    }

    bindPhoto(personInput, toolPhoto, thumbPhoto, f => {
        personFile = f;
    });
    bindPhoto(outfitInput, toolOutfit, thumbOutfit, f => {
        clothingFile = f;
    });

    // 点击“上传照片 / 上传服装”按钮触发隐藏的文件选择框
    btnPhoto.addEventListener('click', () => personInput.click());
    btnOutfit.addEventListener('click', () => outfitInput.click());

    // 移除聊天记录框中的初始空提示
    function clearEmptyTip() {
        const tip = chatBody.querySelector('.empty-tip');
        if (tip) tip.remove();
    }

    // 将真人照片、服装照片追加到聊天记录框
    function appendChatMessage(personDataUrl, clothingDataUrl) {
        clearEmptyTip();

        const msg = document.createElement('div');
        msg.className = 'msg msg-user';

        const imgs = document.createElement('div');
        imgs.className = 'msg-imgs';
        if (personDataUrl) {
            const pImg = document.createElement('img');
            pImg.src = personDataUrl;
            pImg.alt = '真人全身照片';
            imgs.appendChild(pImg);
        }
        if (clothingDataUrl) {
            const cImg = document.createElement('img');
            cImg.src = clothingDataUrl;
            cImg.alt = '服装照片';
            imgs.appendChild(cImg);
        }
        msg.appendChild(imgs);

        chatBody.appendChild(msg);
        chatBody.scrollTop = chatBody.scrollHeight;
    }

    // 弹出层：展示未完成的项目
    function showModal(missingItems) {
        modalList.innerHTML = '';
        missingItems.forEach(label => {
            const item = document.createElement('div');
            item.className = 'modal-item miss';
            const badge = document.createElement('span');
            badge.className = 'badge';
            badge.textContent = '!';
            const itemLabel = document.createElement('span');
            itemLabel.className = 'item-label';
            itemLabel.textContent = label;
            item.appendChild(badge);
            item.appendChild(itemLabel);
            modalList.appendChild(item);
        });
        modalMask.classList.add('show');
    }

    function hideModal() {
        modalMask.classList.remove('show');
    }

    modalCancel.addEventListener('click', hideModal);
    modalOk.addEventListener('click', hideModal);
    modalMask.addEventListener('click', e => {
        if (e.target === modalMask) hideModal();
    });

    // 追加一条左侧系统消息
    function appendBotMessage(elClass, text) {
        const msg = document.createElement('div');
        msg.className = 'msg msg-bot';
        const box = document.createElement('div');
        box.className = elClass;
        box.textContent = text;
        msg.appendChild(box);
        chatBody.appendChild(msg);
        chatBody.scrollTop = chatBody.scrollHeight;
        return box;
    }

    // 将 showapi_res_body.step_status_list 实时渲染到聊天记录框
    function renderStatusList(stepList) {
        // 新一轮请求：若当前没有活动状态框，则新建一个（重复展示完整轮询过程）
        if (!activeStatusBox) {
            const msg = document.createElement('div');
            msg.className = 'msg msg-bot';
            const box = document.createElement('div');
            box.className = 'status-box';

            const head = document.createElement('div');
            head.className = 'status-box-head';
            const spinner = document.createElement('span');
            spinner.className = 'status-spinner';
            const headText = document.createElement('span');
            headText.textContent = '正在生成搭配效果…';
            head.appendChild(spinner);
            head.appendChild(headText);
            box.appendChild(head);

            msg.appendChild(box);
            chatBody.appendChild(msg);
            activeStatusBox = box;
        }

        // 仅清空旧的步骤行，保留头部
        activeStatusBox.querySelectorAll('.status-row').forEach(row => row.remove());
        (stepList || []).forEach(step => {
            const state = step.status || '';
            const row = document.createElement('div');
            row.className = 'status-row' +
                (state === 'SUCCESS' ? ' done' : state === 'FAILED' ? ' fail' : '');

            const dot = document.createElement('span');
            dot.className = 'status-dot';

            const name = document.createElement('span');
            name.className = 'step-name';
            name.textContent = step.step_name || '';

            const stateEl = document.createElement('span');
            stateEl.className = 'step-state';
            stateEl.textContent = state;

            row.appendChild(dot);
            row.appendChild(name);
            row.appendChild(stateEl);
            activeStatusBox.appendChild(row);
        });
        chatBody.scrollTop = chatBody.scrollHeight;
    }

    // 停止轮询
    function stopPolling() {
        if (pollTimer !== null) {
            clearInterval(pollTimer);
            pollTimer = null;
        }
    }

    // 每 2 秒轮询一次任务状态，直至 SUCCESS / FAILED
    function startPolling(taskId) {
        stopPolling();
        // 新一轮请求：重置状态框引用，便于本次轮询新建并展示完整过程
        activeStatusBox = null;
        const QUERY_URL = 'https://route.showapi.com/flow/task/query/' +
            taskId + '?appKey=f078EB4BEBDA4f998912362aAC898A82';

        const poll = async () => {
            try {
                const resp = await fetch(QUERY_URL, {method: 'GET'});
                const data = await resp.json();
                const body = data.showapi_res_body
                if (!body) return;

                // 实时显示步骤名称（含状态）
                renderStatusList(body.step_status_list);

                if (body.status === 'SUCCESS') {
                    appendBotMessage('status-summary ok',
                        '✅ 试穿效果生成成功');
                    // 取试穿结果图地址（兼容 showapi_res_body 与顶层两种返回层级）
                    const tryonUrl =
                        (body.flow_result && body.flow_result.output && body.flow_result.output.tryon_result_url) ||
                        (data.flow_result && data.flow_result.output && data.flow_result.output.tryon_result_url) ||
                        '';
                    if (tryonUrl) {
                        const resultMsg = document.createElement('div');
                        resultMsg.className = 'msg msg-bot';
                        const resultImgs = document.createElement('div');
                        resultImgs.className = 'msg-imgs';
                        const resultImg = document.createElement('img');
                        resultImg.src = tryonUrl;
                        resultImg.alt = '试穿效果';
                        resultImg.classList.add('result-img-locked'); // 先虚化锁定
                        resultImgs.appendChild(resultImg);
                        resultMsg.appendChild(resultImgs);
                        chatBody.appendChild(resultMsg);
                        chatBody.scrollTop = chatBody.scrollHeight;
                        // 弹出付款解锁弹层，倒计时结束后自动显示清晰结果图
                        openPaywall(resultImg);
                    }
                    console.log('任务执行成功：', body);
                    stopPolling();
                } else if (body.status === 'FAILED') {
                    appendBotMessage('status-summary fail',
                        '❌ 试穿效果生成失败（task_id: ' + taskId + '）');
                    console.error('任务执行失败：', body);
                    stopPolling();
                }
                // RUNNING / PENDING：等待下一次轮询
            } catch (err) {
                console.error('轮询请求失败：', err);
            }
        };

        poll();
        pollTimer = setInterval(poll, 2000);
    }

    // ===== 图片放大预览：打开 / 关闭 =====
    function openLightbox(src) {
        imgLightboxImg.src = src;
        imgLightbox.classList.add('show');
    }

    function closeLightbox() {
        imgLightbox.classList.remove('show');
        imgLightboxImg.src = '';
    }

    // 打开付款解锁弹层：结果图保持虚化，倒计时结束后自动解锁
    function openPaywall(lockedImg) {
        paywallQrImg.src = PAYWALL_QR_URL;
        let seconds = UNLOCK_SECONDS;
        paywallCountdown.textContent = seconds;
        paywallMask.classList.add('show');
        if (paywallTimer) clearInterval(paywallTimer);
        paywallTimer = setInterval(() => {
            seconds -= 1;
            if (seconds <= 0) {
                closePaywall(lockedImg);
            } else {
                paywallCountdown.textContent = seconds;
            }
        }, 1000);
    }

    // 关闭弹层并解除结果图虚化
    function closePaywall(lockedImg) {
        if (paywallTimer) {
            clearInterval(paywallTimer);
            paywallTimer = null;
        }
        paywallMask.classList.remove('show');
        // 解除聊天记录中所有被虚化锁定的结果图
        chatBody.querySelectorAll('.result-img-locked').forEach(img => img.classList.remove('result-img-locked'));
    }

    // 聊天记录中的照片点击后单独放大（用户照片与结果图均生效）
    chatBody.addEventListener('click', e => {
        const img = e.target.closest('.msg-imgs img');
        if (!img) return;
        if (img.classList.contains('result-img-locked')) return; // 未解锁前不放大预览
        openLightbox(img.src);
    });

    imgLightboxClose.addEventListener('click', closeLightbox);
    imgLightbox.addEventListener('click', e => {
        if (e.target === imgLightbox) closeLightbox();
    });
    document.addEventListener('keydown', e => {
        if (e.key === 'Escape' && imgLightbox.classList.contains('show')) closeLightbox();
    });

    // ===== 发送按钮点击逻辑 =====
    sendBtn.addEventListener('click', async () => {
        // 1. 校验两项是否完成
        const missing = [];
        if (!personFile) missing.push('请上传真人全身照片');
        if (!clothingFile) missing.push('请上传服装照片');

        // 有任意一项未完成：弹出层提示，不发送请求
        if (missing.length > 0) {
            showModal(missing);
            return;
        }

        // 1.5 校验照片格式：仅支持 jpg/jpeg
        function isValidJpegPhoto(file) {
            const ext = (file.name || '').toLowerCase();
            const type = (file.type || '').toLowerCase();
            return ext.endsWith('.jpg') || ext.endsWith('.jpeg') || type === 'image/jpeg';
        }

        const formatInvalid = [];
        if (!isValidJpegPhoto(personFile)) formatInvalid.push('真人全身照片格式不支持，请上传 jpg/jpeg 格式照片');
        if (!isValidJpegPhoto(clothingFile)) formatInvalid.push('服装照片格式不支持，请上传 jpg/jpeg 格式照片');

        // 照片格式不符合要求：弹出层提示，不发送请求
        if (formatInvalid.length > 0) {
            showModal(formatInvalid);
            return;
        }

        // 两项均已完成

        // 2. 读取图片：DataURL 用于聊天记录预览，纯 base64 用于接口提交
        const [personDataUrl, clothingDataUrl, personBase64, clothingBase64] = await Promise.all([
            readFileAsDataURL(personFile),
            readFileAsDataURL(clothingFile),
            readFileAsBase64(personFile),
            readFileAsBase64(clothingFile)
        ]);

        // 3. 将真人照片、服装照片发送到聊天记录框
        appendChatMessage(personDataUrl, clothingDataUrl);

        // 4. 以 POST（application/json）方式发送请求
        //    person_image：真人全身照片 base64 字符串
        //    clothing_image：服装照片 base64 字符串
        //    user_prompt：默认参数（固定文案）
        const requestBody = {
            person_image: personBase64,
            clothing_image: clothingBase64,
            user_prompt: "帮我穿上衣服"
        };

        // 新一轮发送前停止旧的轮询
        stopPolling();

        try {
            const resp = await fetch(API_URL, {
                method: 'POST',
                headers: {'Content-Type': 'application/json'},
                body: JSON.stringify(requestBody)
            });
            const data = await resp.json();
            console.log(data);
            // 5. 请求成功：取出 showapi_res_body.task_id 赋值给 task_id，并在控制台输出
            task_id = data.showapi_res_body.task_id;
            console.log(task_id);

            // 6. 开始每 2 秒轮询任务状态
            startPolling(task_id);
        } catch (err) {
            console.error('请求失败：', err);
        }
    });
})();/**/