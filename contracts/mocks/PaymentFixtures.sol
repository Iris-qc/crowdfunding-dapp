// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Crowdfunding} from "../Crowdfunding.sol";

contract RejectPayment {
    function claim(Crowdfunding project, uint256 id) external {
        project.claimPayment(id);
    }

    receive() external payable {
        revert();
    }
}

// 仅用于验证 EVM 强制转账不会进入业务账目。
contract ForcedBalance {
    constructor(address payable recipient) payable {
        selfdestruct(recipient);
    }
}

// 测试夹具：在接收款项时尝试重复领取并捕获失败。
contract ReentryProbe {
    Crowdfunding private target;
    uint256 private proposalId;
    bool public blocked;
    uint256 public received;

    function claim(Crowdfunding project, uint256 id) external {
        target = project;
        proposalId = id;
        project.claimPayment(id);
    }

    receive() external payable {
        received += msg.value;
        try target.claimPayment(proposalId) {} catch { blocked = true; }
    }
}
