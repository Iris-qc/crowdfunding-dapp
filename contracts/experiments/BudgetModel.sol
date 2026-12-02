// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

/// @dev 仅用于比较预算预留时点。部署脚本不使用此合约。
contract BudgetModel {
    struct Request { uint256 amount; bool approved; bool paid; }

    bool public immutable reservesOnSubmit;
    uint256 public available;
    uint256 public reserved;
    Request[] public requests;

    error Unavailable();
    error InvalidStep();

    constructor(bool reserveEarly) payable {
        reservesOnSubmit = reserveEarly;
        available = msg.value;
    }

    function submit(uint256 amount) external {
        if (amount == 0) revert InvalidStep();
        if (reservesOnSubmit) {
            if (amount > available) revert Unavailable();
            available -= amount;
            reserved += amount;
        }
        requests.push(Request(amount, false, false));
    }

    function reject(uint256 id) external {
        Request storage request = requests[id];
        if (request.approved || request.paid) revert InvalidStep();
        request.paid = true; // Finalized without payment in the research prototype.
        if (reservesOnSubmit) {
            reserved -= request.amount;
            available += request.amount;
        }
    }

    function recordSupport(uint256 id) external {
        if (requests[id].approved || requests[id].paid) revert InvalidStep();
        requests[id].approved = true;
    }

    function pay(uint256 id, address payable recipient) external {
        Request storage request = requests[id];
        if (!request.approved || request.paid) revert InvalidStep();
        if (reservesOnSubmit) {
            reserved -= request.amount;
        } else {
            if (request.amount > available) revert Unavailable();
            available -= request.amount;
        }
        request.paid = true;
        (bool success,) = recipient.call{value: request.amount}("");
        if (!success) revert InvalidStep();
    }
}
